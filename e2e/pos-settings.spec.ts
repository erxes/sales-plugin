import type { Page } from '@playwright/test';
import { expectAccessible, expectError, test, unique, unitIn } from './fixtures.ts';
import {
  button,
  confirmed,
  expect,
  expectValues,
  openTab,
  pick,
  pushFromTill,
  save,
  textbox,
} from './settings.ts';

// A POS's settings page, in the browser: each tab saves and shows after a reload, a new token
// keeps what is typed, and a POS with orders stays. Adding a POS is in pos.spec.ts.

/** Fills each tab of a POS's settings page with `name`, the branch, department and category. */
const fillPos = async (page: Page, [name, branch, team, category]: string[]) => {
  await textbox(page, 'Name').fill(name ?? '');
  await textbox(page, 'Description').fill('Front counter');
  await page.getByRole('switch', { name: 'Online' }).click();
  await textbox(page, 'Web address').fill('shop.example.com');

  for (const [opener, item] of [
    [/^Admins:/, 'Olivia Owner'],
    [/^Branch:/, branch],
    [/^Department:/, team],
    [/^May sell stock of:/, branch],
  ] as const) {
    await pick(page, opener, item ?? '');
  }

  await openTab(page, 'Till');
  await pick(page, /^Order types:/, 'Eat in');
  await pick(page, /^Categories the till opens on:/, category ?? '');
  await textbox(page, "A day's first order number").fill('100');
  await page.getByRole('spinbutton', { name: 'Service charge, %' }).fill('10');
  await openTab(page, 'Payment types');

  for (const title of ['Voucher', 'Golomt']) {
    await button(page, 'Add payment').click();
    await textbox(page, 'Payment code').last().fill(title.toLowerCase());
    await textbox(page, 'Payment title').last().fill(title);
  }

  // A row's remove button names it, as the stages' do.
  await expect(button(page, 'Remove Golomt')).toBeVisible();
  await page.getByRole('region', { name: 'Payment types' }).getByRole('button').last().click();
  await openTab(page, 'Selling rules');
  await page.getByRole('switch', { name: 'Refuse to sell what is out of stock' }).click();
  await pick(page, /^Sell these categories without stock:/, category ?? '');
  await page.getByRole('switch', { name: 'Issue an eBarimt receipt for each paid order' }).click();
  await openTab(page, 'Menu');
  await button(page, 'Add group').click();
  await textbox(page, 'Group name').fill('Coffee');
  await openTab(page, 'Tables');
  await button(page, 'Add table').click();
  await textbox(page, 'Table code').fill('T1');
};

test('each section of a POS saves, and shows after a reload', async ({
  page,
  api,
  sales,
  errors,
}) => {
  const branch = await unitIn(api, sales, { kind: 'branch', name: `Branch ${unique()}` });
  const team = await unitIn(api, sales, { kind: 'department', name: `Dept ${unique()}` });
  const category = await api.productCategories.create({ name: `Drinks ${unique()}` });
  const { id, name } = await sales.pos.create({ name: `Till ${unique()}` });

  await page.goto(`/sales/settings/pos/${id}`);
  await fillPos(page, [`${name} renamed`, branch.name, team.name, category.name]);
  await expectAccessible(page);
  await save(page, 'POS saved');
  await expect(page.getByRole('navigation', { name: 'breadcrumb' })).toContainText('renamed');
  // The open tab is in the address, so the reload keeps it.
  await page.reload();
  await expect(textbox(page, 'Table code')).toHaveValue('T1');
  await openTab(page, 'General');
  await expect(button(page, /^Branch:/)).toContainText(branch.name);
  await openTab(page, 'Selling rules');
  await expect(button(page, /^Sell these categories without stock:/)).toContainText(category.name);
  await openTab(page, 'Payment types');
  await expectValues(textbox(page, 'Payment title'), ['Voucher']);
  await openTab(page, 'Menu');
  await expect(textbox(page, 'Group name')).toHaveValue('Coffee');
  await expect(sales.pos.get({ id })).resolves.toMatchObject({
    description: 'Front counter',
    pdomain: 'shop.example.com',
    beginNumber: '100',
    serviceChargePercent: 10,
    departmentId: team.id,
    allowBranchIds: [branch.id],
    allowTypes: ['eat'],
    initialCategoryIds: [category.id],
    issueEbarimt: true,
    slots: [{ code: 'T1' }],
  });
  expect(errors).toEqual([]);
});

test('a new token keeps typed settings, and a POS with orders stays', async ({
  page,
  sales,
  pluginURL,
  errors,
}) => {
  const pos = await sales.pos.create({ name: `Till ${unique()}` });
  const empty = await sales.pos.create({ name: `Spare ${unique()}` });
  const order = { id: unique(), number: 'S-1', createdAt: new Date().toISOString(), lines: [] };

  await pushFromTill(page, `${pluginURL}/pos-client/orders`, pos.token, { orders: [order] });
  await page.goto(`/sales/settings/pos/${pos.id}`);
  await textbox(page, 'Description').fill('Typed, not saved');
  await openTab(page, 'Sign-in');
  await confirmed(page, 'Issue new token');
  await expect(page.getByRole('textbox', { name: 'Client token' })).toHaveValue(/^pos_/);
  await button(page, 'Done').click();
  await expect(page.getByRole('tab', { name: /^General/ })).toContainText('Not saved');
  await openTab(page, 'General');
  await expect(textbox(page, 'Description')).toHaveValue('Typed, not saved');
  await confirmed(page, 'Delete POS');
  await expect(page.getByText('This POS has orders, so it stays')).toBeVisible();
  expectError(errors, /409/);
  await page.goto(`/sales/settings/pos/${empty.id}`);
  await confirmed(page, 'Delete POS');
  await expect(page).toHaveURL(/\/sales\/settings\/pos$/);
  await expect(page.getByRole('cell', { name: empty.name })).toHaveCount(0);
  expect(errors).toEqual([]);
});
