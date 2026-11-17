import type { Client } from '@sales/api';
import { type coreClient, expectAccessible, openRow, unique } from './fixtures.ts';
import {
  erkhetOn,
  expect,
  expectMnt,
  LOADED,
  openSettingsRow,
  pick,
  pipelineWith,
  productIn,
  removeRow,
  saved,
  test,
} from './integrations.ts';

// Erkhet: its settings, what a deal sends it and the history of that, and the stock it counts.

test('Erkhet general settings are checked, saved and kept', async ({
  page,
  sales,
  fakes,
  errors,
}) => {
  test.setTimeout(60_000);
  await page.goto('/sales/settings/erkhet/general');
  await page.getByLabel('Address').fill(fakes.erkhet.url);
  await page.getByLabel('API key').fill('e2e-key');
  await page.getByLabel('API secret').fill('e2e-secret');
  await page.getByLabel('Token').fill('e2e-token');
  await page.getByLabel('Accountant email').fill('not an email');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('An email address')).toBeVisible();
  await expect(page.getByLabel('API key')).toHaveValue('e2e-key');

  await page.getByLabel('Accountant email').fill('accountant@e2e.test');
  await page.getByRole('combobox', { name: 'Default payment' }).click();
  await page.getByRole('option', { name: 'Cash' }).click();
  await page.getByLabel('Sales account').fill('5101');
  await saved(page, /erkhet\/saveSettings/, () =>
    page.getByRole('button', { name: 'Save' }).click(),
  );
  await expect(page.getByText('Settings saved')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Address')).toHaveValue(fakes.erkhet.url, LOADED);
  await expect(page.getByLabel('Sales account')).toHaveValue('5101');
  // The secret stays on the server; its box says it is kept.
  await expect(page.getByLabel('API secret')).toHaveValue('');
  await expect(page.getByText('Saved. Leave empty to keep it.').first()).toBeVisible();
  await expect(sales.erkhet.settings()).resolves.toMatchObject({
    url: fakes.erkhet.url,
    apiKey: 'e2e-key',
    userEmail: 'accountant@e2e.test',
    defaultPay: 'cashAmount',
    saleAccount: '5101',
    hasSecret: true,
  });
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('Erkhet stages are added, edited and deleted', async ({ page, sales, errors }) => {
  test.setTimeout(60_000);

  const { board } = await pipelineWith(sales, ['New', 'Won']);
  const title = `Sale ${unique()}`;

  await page.goto('/sales/settings/erkhet/stages');
  await page.getByRole('button', { name: 'Add stage' }).first().click();
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: /^Pipeline:/ }).click();
  await page.getByPlaceholder('Search').fill(board.name);
  await page.getByRole('option', { name: `${board.name} / Retail` }).click();
  await page.getByRole('combobox', { name: 'Stage', exact: true }).click();
  await page.getByRole('option', { name: 'Won' }).click();
  await page.getByRole('combobox', { name: 'VAT' }).click();
  await page.getByRole('option', { name: 'Yes' }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/erkhet\/stages$/);
  await expect(page.getByRole('row', { name: title })).toContainText(
    `${board.name} / Retail / Won · Record a sale`,
  );

  await openSettingsRow(page, title);
  await expect(page.getByLabel('Title')).toHaveValue(title, LOADED);
  await page.getByRole('combobox', { name: 'On entering the stage' }).click();
  await page.getByRole('option', { name: 'Move stock' }).click();
  await page.getByRole('button', { name: 'Add rule' }).click();
  await page.getByLabel('From account').fill('101');
  await page.getByLabel('From location').fill('A1');
  await page.getByLabel('To account').fill('102');
  await page.getByLabel('To location').fill('B1');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/erkhet\/stages$/);
  await expect(page.getByRole('row', { name: title })).toContainText('Won · Move stock');
  await expect(
    sales.erkhet.stageConfigs().then((all) => all.find((one) => one.title === title)),
  ).resolves.toMatchObject({
    kind: 'move',
    hasVat: true,
    moveRules: [{ account: '101', location: 'A1', moveAccount: '102', moveLocation: 'B1' }],
  });

  await removeRow(page, title);
  expect(errors).toEqual([]);
});

test('Erkhet POS settings are added, edited and deleted', async ({ page, sales, errors }) => {
  test.setTimeout(60_000);

  const pos = await sales.pos.create({ name: `Till ${unique()}` });

  await page.goto('/sales/settings/erkhet/pos');
  await page.getByRole('button', { name: 'Add POS' }).first().click();
  await pick(page, 'POS', pos.name, pos.name);
  await page.getByLabel('Stock account').fill('101');
  await page.getByLabel('Stock location').fill('A1');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/erkhet\/pos$/);
  await expect(page.getByRole('row', { name: pos.name })).toContainText('101 / A1');

  await openSettingsRow(page, pos.name);
  await expect(page.getByLabel('Stock account')).toHaveValue('101', LOADED);
  await page.getByRole('switch', { name: 'Send to Erkhet' }).click();
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/erkhet\/pos$/);
  await expect(page.getByRole('row', { name: pos.name })).toContainText('Off');
  await expect(
    sales.erkhet.posConfigs().then((all) => all.find((one) => one.posId === pos.id)),
  ).resolves.toMatchObject({ enabled: false, account: '101', location: 'A1' });

  await removeRow(page, pos.name);
  expect(errors).toEqual([]);
});

/** A deal in a pipeline whose "Won" stage sends a sale to Erkhet, moved there; its sync logs. */
const dealSentToErkhet = async (api: ReturnType<typeof coreClient>, sales: Client) => {
  const { stage } = await pipelineWith(sales, ['New', 'Won']);
  const product = await productIn(api, 'Chair');

  await sales.erkhet.saveStageConfig({
    stageId: stage('Won')?.id ?? '',
    kind: 'sale',
    title: `Won ${unique()}`,
  });

  const deal = await sales.deals.create({
    stageId: stage('New')?.id ?? '',
    name: `Chairs ${unique()}`,
    lines: [{ productId: product.id, quantity: 4, unitPrice: 50_000 }],
  });

  await sales.deals.move({ id: deal.id, stageId: stage('Won')?.id ?? '' });

  const logs = async () =>
    (await sales.erkhet.syncLogs({ contentType: 'deal', contentId: deal.id })).items;

  await expect
    .poll(async () => (await logs()).map((log) => log.status), LOADED)
    .toEqual([expect.stringMatching(/success|failed/)]);

  return { deal, logs };
};

test('a failed Erkhet sync shows why, and sending it again tries once more', async ({
  page,
  api,
  sales,
  fakes,
  errors,
}) => {
  test.setTimeout(90_000);
  await erkhetOn(sales, fakes.erkhet);
  fakes.erkhet.control.refuse = `No such account ${unique()}`;

  const { deal, logs } = await dealSentToErkhet(api, sales);
  const [failed] = await logs();

  expect(failed).toMatchObject({ status: 'failed', error: expect.any(String) });

  await page.goto('/sales/erkhet/history');
  await expect(page.getByRole('row', { name: failed?.error ?? '' }).first()).toContainText(
    'Failed',
  );
  await expectAccessible(page);

  // The history opens a sync in its side sheet, as a link to it does.
  await page.goto(`/sales/erkhet/history?log=${failed?.id ?? ''}`);

  const sheet = page.getByRole('dialog');

  await expect(sheet.getByRole('button', { name: deal.name })).toBeVisible();
  await expect(sheet.getByText(failed?.error ?? '').first()).toBeVisible();
  await sheet.getByRole('button', { name: 'Send again' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();

  // Still refused: it stays failed, with its reason and the button to try again.
  await expect.poll(async () => (await logs())[0]?.sentAt, LOADED).not.toEqual(failed?.sentAt);
  await expect(sheet.getByRole('button', { name: 'Send again' })).toBeEnabled();
  await expect(sheet.getByText(failed?.error ?? '').first()).toBeVisible();
  expect(errors).toEqual([]);
  await expectAccessible(page);
});

test('a deal Erkhet refused is sent again once Erkhet takes it', async ({
  page,
  api,
  sales,
  fakes,
  errors,
}) => {
  test.setTimeout(90_000);
  await expectMnt(api);
  await erkhetOn(sales, fakes.erkhet);

  const refusal = `No such account ${unique()}`;

  fakes.erkhet.control.refuse = refusal;

  const { logs } = await dealSentToErkhet(api, sales);

  const [refused] = await logs();

  expect(refused).toMatchObject({ status: 'failed', error: refusal });
  await page.goto('/sales/erkhet/history');

  // The products the deal sells went to Erkhet too, and were refused the same way.
  const row = page.getByRole('row', { name: refusal }).filter({ hasText: 'Deal' });

  await expect(row).toContainText('Failed');
  await openRow(row, refused?.action ?? '');

  const sheet = page.getByRole('dialog');

  await expect(sheet.getByText(refusal).first()).toBeVisible();
  fakes.erkhet.control.refuse = null;
  await sheet.getByRole('button', { name: 'Send again' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();

  // Taken: the log reads synced in the sheet and the list, without a reload.
  await expect(sheet.getByText('Synced', { exact: true })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Send again' })).toBeHidden();
  expect(fakes.erkhet.received).toHaveLength(1);
  await expect(logs()).resolves.toMatchObject([{ status: 'success' }]);
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(row).toBeHidden();
  expect(errors).toEqual([]);
});

test('the stock page shows what Erkhet counts', async ({ page, api, sales, fakes, errors }) => {
  test.setTimeout(60_000);
  await erkhetOn(sales, fakes.erkhet);

  const counted = await productIn(api, 'Lamp');
  const missing = await productIn(api, 'Rug');

  fakes.erkhet.stock['101'] = { A1: { [counted.code ?? '']: 7 } };

  await page.goto('/sales/erkhet/remainders');
  await expect(page.getByRole('button', { name: 'Look up' })).toBeDisabled(LOADED);
  await expectAccessible(page);
  await pick(page, 'Products', counted.name, counted.name);
  await pick(page, 'Products', missing.name, missing.name);
  await page.getByLabel('Stock account').fill('101');
  await page.getByLabel('Stock location').fill('A1');
  await page.getByRole('button', { name: 'Look up' }).click();

  await expect(page.getByRole('row', { name: counted.name })).toContainText('7');
  await expect(page.getByRole('row', { name: counted.name })).toContainText('101/A1: 7');
  await expect(page.getByRole('row', { name: missing.name })).toContainText('0');
  await expectAccessible(page);
  expect(errors).toEqual([]);
});
