import type { Locator, Page } from '@playwright/test';
import { expect as baseExpect, expectAccessible, openRow, test, unique } from './fixtures.ts';

// The pages of a POS the test creates, in the browser: the orders table with its filters and
// sums, an order's and a cover's panel, the reports, and a long list. The till's orders are
// pushed to /pos-client, as the POS app sends them. The settings are in setup-actions.spec.ts.

// Each flow takes several saves and axe runs: on a busy shared stack a page can take seconds to
// answer, and a flow up to a minute.
test.describe.configure({ timeout: 60_000 });

const expect = baseExpect.configure({ timeout: 10_000 });

const button = (on: Page | Locator, name: string | RegExp) =>
  on.getByRole('button', { name, exact: true });

const sums = (page: Page) => page.getByLabel('Orders summary').getByRole('definition');

/** Sends what the POS app sends, signed with its POS's token. */
const pushFromTill = async (page: Page, url: string, token: string, body: unknown) => {
  const headers = { authorization: `Bearer ${token}` };
  const response = await page.request.post(url, { headers, data: body });

  expect(response.ok(), await response.text()).toBe(true);
};

type Line = [name: string, quantity: number, unitPrice: number];

type Sale = { number: string; lines: Line[]; paid?: boolean; buyer?: string };

/** Orders as the till sends them, in the smallest unit; paid in cash unless `paid` is false. */
const pushOrders = async (page: Page, till: { url: string; token: string }, orders: Sale[]) => {
  const now = new Date().toISOString();

  const sent = orders.map(({ number, lines, paid = true, buyer }) => ({
    id: `client-${unique()}`,
    number,
    status: paid ? 'complete' : 'new',
    createdAt: now,
    paidAt: paid ? now : null,
    cashAmount: paid ? lines.reduce((sum, [, quantity, price]) => sum + quantity * price, 0) : 0,
    ...(buyer ? { buyerType: 'customer', buyerId: buyer } : {}),
    lines: lines.map(([name, quantity, unitPrice]) => ({
      productId: `e2e-${name}`,
      name,
      quantity,
      unitPrice,
    })),
  }));

  await pushFromTill(page, `${till.url}/pos-client/orders`, till.token, { orders: sent });
};

/** Filters the list by `field`: typed for a text field, picked for a list. */
const filterBy = async (page: Page, field: string, value: string, typed = true) => {
  await button(page, 'Filter').click();
  await page.getByRole('option', { name: field, exact: true }).click();

  if (!typed) return page.getByRole('option', { name: value }).click();
  await page.getByRole('textbox', { name: field === 'Search' ? 'Search' : 'Value' }).fill(value);
  await page.keyboard.press('Enter');
};

test('the orders table filters, searches and sums what it shows', async ({
  page,
  api,
  sales,
  pluginURL,
  errors,
}) => {
  const pos = await sales.pos.create({ name: `Cafe ${unique()}` });
  const buyer = await api.customers.create({ firstName: 'Bayar', lastName: unique() });
  const rows = page.getByRole('row').filter({ hasText: /^[ABC]-/ });

  await pushOrders(page, { url: pluginURL, token: pos.token }, [
    { number: 'A-1', lines: [['Latte', 2, 250_000]], buyer: buyer.id },
    { number: 'B-1', lines: [['Tea', 1, 100_000]] },
    { number: 'C-1', lines: [['Cake', 3, 50_000]], paid: false },
  ]);
  await page.goto(`/sales/pos/${pos.id}/orders`);
  await expect(sums(page)).toHaveText(['MNT 7,500.00', 'MNT 6,000.00', 'MNT 0.00']);
  await expect(page.getByRole('row', { name: /^A-1/ })).toContainText(
    `Bayar ${buyer.lastName ?? ''}`,
  );
  await filterBy(page, 'Number', 'A-1');
  await expect(rows).toHaveCount(1);
  await expect(sums(page)).toHaveText(['MNT 5,000.00', 'MNT 5,000.00', 'MNT 0.00']);
  await expectAccessible(page);
  await button(page, 'Remove Number filter').click();
  await filterBy(page, 'Status', 'New', false);
  await expect(rows).toHaveText([/^C-1/]);
  await button(page, 'Remove Status filter').click();
  await filterBy(page, 'Search', 'B-1');
  await expect(rows).toHaveText([/^B-1/]);
  await expect(sums(page).first()).toHaveText('MNT 1,000.00');
  // Unpaid orders are one filter away: those with no Paid date.
  await page.goto(`/sales/pos/${pos.id}/orders`);
  await button(page, 'Filter').click();
  await page.getByRole('option', { name: 'Paid', exact: true }).click();
  await page.getByRole('combobox', { name: 'Operator' }).click();
  await page.getByRole('option', { name: /empty|not set|unpaid/i }).click({ timeout: 3_000 });
  await expect(rows).toHaveText([/^C-1/]);
  expect(errors).toEqual([]);
});

test('changed payments of a paid order show in its panel, the table and the sums', async ({
  page,
  sales,
  pluginURL,
  errors,
}) => {
  const created = await sales.pos.create({ name: `Cafe ${unique()}` });
  const { productGroups: _groups, slots: _slots, ...pos } = await sales.pos.get({ id: created.id });
  const panel = page.locator('[data-record-side-panel]');

  await sales.pos.update({ ...pos, paymentTypes: [{ type: 'voucher', title: 'Voucher' }] });
  await pushOrders(page, { url: pluginURL, token: created.token }, [
    { number: 'P-1', lines: [['Latte', 2, 250_000]] },
  ]);
  await page.goto(`/sales/pos/${pos.id}/orders`);
  await openRow(page, 'P-1');
  await expect(panel.getByRole('cell', { name: 'Latte' })).toBeVisible();
  await panel.getByRole('tab', { name: 'Activity' }).click();
  await expectAccessible(page);
  await panel.getByRole('tab', { name: 'Payments' }).click();
  await button(panel, 'Change payments').click();
  await panel.getByLabel('Cash').fill('3000');
  await panel.getByLabel('Voucher').fill('1000');
  await expect(panel.getByText('MNT 1,000.00 left to assign')).toBeVisible();
  await expect(button(panel, 'Save')).toBeDisabled();
  await panel.getByLabel('Voucher').fill('2000');
  await expectAccessible(page);
  await button(panel, 'Save').click();
  await expect(panel.getByText('Voucher')).toBeVisible();
  await expect(page.getByRole('row', { name: /^P-1/ })).toContainText(
    'MNT 3,000.00MNT 0.00MNT 5,000.00',
  );
  await expect(page.getByLabel('Orders summary')).toContainText('VoucherMNT 2,000.00');
  expect(errors).toEqual([]);
});

test('deleting a cover closes its panel and empties the list', async ({
  page,
  sales,
  pluginURL,
  errors,
}) => {
  const pos = await sales.pos.create({ name: `Shop ${unique()}` });
  const cover = { id: `cover-${unique()}`, endAt: new Date().toISOString(), note: null };

  await pushFromTill(page, `${pluginURL}/pos-client/covers`, pos.token, cover);
  await page.goto(`/sales/pos/${pos.id}/covers`);
  await page
    .getByRole('row')
    .nth(1)
    .getByText(/^\w{3} \d+, \d{4}/)
    .first()
    .click();
  await button(page, 'Cover actions').click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await button(page, 'Confirm').click();
  await expect(page.getByText('No covers yet')).toBeVisible();
  await expect(page.locator('[data-record-side-panel]')).toBeHidden();
  expect(errors).toEqual([]);
});

test('each report starts empty, then adds up the orders the till pushed', async ({
  page,
  api,
  sales,
  pluginURL,
  errors,
}) => {
  const pos = await sales.pos.create({ name: `Bar ${unique()}` });
  const buyer = await api.customers.create({ firstName: 'Bayar', lastName: unique() });

  for (const [report, empty] of [
    ['products', 'Nothing sold yet'],
    ['lines', 'No lines yet'],
    ['summary', 'No paid orders yet'],
    ['buyers', 'No buyers yet'],
  ]) {
    await page.goto(`/sales/pos/${pos.id}/${report}`);
    await expect(page.getByText(empty ?? '')).toBeVisible();
  }

  await pushOrders(page, { url: pluginURL, token: pos.token }, [
    { number: 'A-1', lines: [['Latte', 2, 250_000]], buyer: buyer.id },
    {
      number: 'B-1',
      lines: [
        ['Latte', 1, 250_000],
        ['Tea', 1, 100_000],
      ],
    },
    { number: 'C-1', lines: [['Cake', 3, 50_000]], paid: false },
  ]);
  await page.goto(`/sales/pos/${pos.id}/products`);
  await expect(page.getByRole('row', { name: /^Latte/ })).toContainText(/3MNT\s7,500\.00$/);
  await expect(page.getByRole('row', { name: /^Tea/ })).toContainText(/1MNT\s1,000\.00$/);
  await page.goto(`/sales/pos/${pos.id}/lines`);
  await expect(page.getByRole('cell', { name: /^[ABC]-1$/ })).toHaveCount(4);
  await page.goto(`/sales/pos/${pos.id}/summary`);
  await expect(page.getByRole('row').nth(1)).toContainText('2MNT 8,500.00MNT 8,500.00MNT 0.00');
  await expect(sums(page).first()).toHaveText('MNT 8,500.00');
  await page.goto(`/sales/pos/${pos.id}/buyers`);
  await expect(page.getByRole('row', { name: /Bayar/ })).toContainText('Customer1MNT 5,000.00');
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('sixty orders load as the table scrolls, and the sums count them all', async ({
  page,
  sales,
  pluginURL,
  errors,
}) => {
  const pos = await sales.pos.create({ name: `Busy ${unique()}` });
  const tea: Line[] = [['Tea', 1, 1_000]];
  const sixty = Array.from({ length: 60 }, (_, at) => ({ number: `L-${at + 10}`, lines: tea }));

  await pushOrders(page, { url: pluginURL, token: pos.token }, sixty);
  await page.goto(`/sales/pos/${pos.id}/orders`);
  await expect(page.getByText('60 records')).toBeVisible();
  await expect(sums(page).first()).toHaveText('MNT 600.00');
  await expect
    .poll(async () => {
      // The wheel, as a person scrolls: the next page's rows replace the last one under it.
      await page.getByRole('table').hover();
      await page.mouse.wheel(0, 4_000);

      return page.getByRole('row', { name: /^L-\d\d/ }).count();
    })
    .toBe(60);
  expect(errors).toEqual([]);
});
