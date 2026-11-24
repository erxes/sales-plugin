import type { APIRequestContext } from '@playwright/test';
import {
  answerTo,
  expect,
  expectAccessible,
  openRow,
  pageAction,
  test,
  unique,
} from './fixtures.ts';

/** Sends what the POS app sends, signed with its POS's token. */
const pushFromTill = async (
  till: { request: APIRequestContext; pluginURL: string; token: string },
  path: '/orders' | '/covers',
  body: unknown,
) => {
  const response = await till.request.post(`${till.pluginURL}/pos-client${path}`, {
    headers: { authorization: `Bearer ${till.token}` },
    data: body,
  });

  expect(response.ok(), await response.text()).toBe(true);

  return response;
};

test('a POS is set up in settings, given a token and listed in the sidebar', async ({
  page,
  errors,
}) => {
  const name = `Till ${unique()}`;

  await page.goto('/sales/settings/pos');
  await pageAction(page, 'Add POS').click();
  await page.getByLabel('Name').fill(name);
  await page.getByRole('button', { name: 'Save' }).click();

  // The token shows once, then the POS's settings open.
  const dialog = page.getByRole('dialog', { name: 'Client token' });

  await expect(dialog.getByLabel('Client token')).toHaveValue(/^pos_/);
  await expectAccessible(page);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(page).toHaveURL(/\/sales\/settings\/pos\/[^/]+$/);
  await expect(
    page.getByRole('navigation', { name: 'breadcrumb' }).locator('[aria-current="page"]'),
  ).toHaveText(name);

  await page.getByRole('tab', { name: /^Selling rules/ }).click();
  await page.getByRole('switch', { name: 'Issue an eBarimt receipt for each paid order' }).click();
  await page.getByRole('tab', { name: /^Payment types/ }).click();
  await page.getByRole('button', { name: 'Add payment' }).click();
  await page.getByLabel('Payment code').fill('voucher');
  await page.getByLabel('Payment title').fill('Voucher');
  await page.getByRole('button', { name: 'Save', exact: true }).click();
  await expectAccessible(page);

  await page.getByRole('tab', { name: /^Sign-in/ }).click();
  await page.getByRole('button', { name: 'Issue new token' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();
  await expect(
    page.getByRole('dialog', { name: 'Client token' }).getByLabel('Client token'),
  ).toHaveValue(/^pos_/);
  await page.getByRole('button', { name: 'Done' }).click();

  await page.goto('/sales/deals');
  // The POS's own menu item, which holds its Orders and Covers links.
  const entry = page.getByRole('button', { name, exact: true }).locator('xpath=ancestor::li[1]');

  await entry.getByRole('link', { name: 'Orders' }).click();
  await expect(page).toHaveURL(/\/sales\/pos\/[^/]+\/orders$/);
  expect(errors).toEqual([]);
});

test('an order the till pushed shows in the orders table and its sheet', async ({
  page,
  sales,
  pluginURL,
  errors,
}) => {
  const pos = await sales.pos.create({ name: `Cafe ${unique()}` });
  const number = `E2E-${unique()}`;
  const now = new Date().toISOString();

  const till = { request: page.request, pluginURL, token: pos.token };

  const pushed = await pushFromTill(till, '/orders', {
    orders: [
      {
        id: `client-${unique()}`,
        number,
        status: 'complete',
        type: 'eat',
        createdAt: now,
        paidAt: now,
        cashAmount: 500_000,
        lines: [{ productId: 'e2e-latte', name: 'Latte', quantity: 2, unitPrice: 250_000 }],
      },
    ],
  });

  expect(await pushed.json()).toMatchObject({ orders: [{ id: expect.any(String) }] });

  const listed = answerTo(page, 'posOrders/list');

  await page.goto(`/sales/pos/${pos.id}/orders`);
  await listed;
  await expect(page.getByRole('cell', { name: number })).toBeVisible();
  await expect(page.getByLabel('Orders summary').getByRole('definition').first()).toHaveText(
    'MNT 5,000.00',
  );
  await expectAccessible(page);

  await openRow(page, number);

  // The order opens in core's side panel: lines on Detail, payments on their tab.
  const panel = page.locator('[data-record-side-panel]');

  await expect(panel.getByRole('cell', { name: 'Latte' })).toBeVisible();
  await panel.getByRole('tab', { name: 'Payments' }).click();
  await expect(panel.getByRole('heading', { name: 'Payments' })).toBeVisible();
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('the covers page lists a cash-up and opens it', async ({ page, sales, pluginURL, errors }) => {
  const pos = await sales.pos.create({ name: `Shop ${unique()}` });
  const note = `Checked ${unique()}`;

  await pushFromTill({ request: page.request, pluginURL, token: pos.token }, '/covers', {
    id: `cover-${unique()}`,
    status: 'confirm',
    beginAt: new Date(Date.now() - 8 * 3_600_000).toISOString(),
    endAt: new Date().toISOString(),
    // As the POS hub pushes it, in the smallest unit: 60,000 sold in cash, 59,000 counted.
    details: [
      {
        paidType: 'cash',
        expected: 6_000_000,
        counted: 5_900_000,
        paidSummary: [
          { kind: 'cash', kindOfVal: 20_000, value: 2, amount: 4_000_000 },
          { kind: 'cash', kindOfVal: 1000, value: 19, amount: 1_900_000 },
        ],
      },
      { paidType: 'khaanCard', expected: 4_500_000, counted: 4_500_000 },
    ],
  });

  const listed = answerTo(page, 'posCovers/list');

  await page.goto(`/sales/pos/${pos.id}/covers`);
  await listed;
  await expect(
    page.getByRole('navigation', { name: 'breadcrumb' }).getByText(pos.name),
  ).toBeVisible();
  // Counted over both types, and the 1,000 the cash is short.
  await expect(page.getByRole('cell', { name: /104,000\.00/ })).toBeVisible();
  await expect(page.getByRole('cell', { name: /(^|\D)1,000\.00/ })).toBeVisible();
  await expectAccessible(page);

  // The shift's end opens it; the start beside it reads the same way.
  await page
    .getByRole('row')
    .nth(1)
    .getByRole('cell')
    .first()
    .getByText(/^\w{3} \d+, \d{4}/)
    .click();

  const panel = page.locator('[data-record-side-panel]');

  // Each type: what its orders came to, what was counted, what is missing.
  await expect(
    panel.getByRole('row', { name: /Cash.*60,000\.00.*59,000\.00.*1,000\.00/ }),
  ).toBeVisible();
  await expect(panel.getByRole('row', { name: /khaanCard.*45,000\.00.*45,000\.00/ })).toBeVisible();
  await expect(
    panel.getByRole('row', { name: /Total.*105,000\.00.*104,000\.00.*1,000\.00/ }),
  ).toBeVisible();
  await panel.getByLabel('Note').fill(note);
  await panel.getByRole('button', { name: 'Save note' }).click();
  await expect(panel.getByRole('button', { name: 'Save note' })).toBeDisabled();
  await expectAccessible(page);
  await panel.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('cell', { name: note })).toBeVisible();
  expect(errors).toEqual([]);
});
