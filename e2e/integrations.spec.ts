import { TAXPAYER } from '../api/src/test/fake-posapi.ts';
import { expectAccessible, unique } from './fixtures.ts';
import {
  expect,
  LOADED,
  openSettingsRow,
  pick,
  pipelineWith,
  productIn,
  removeRow,
  saved,
  test,
} from './integrations.ts';

// eBarimt's settings pages: the organisation's connection and taxes, the stages that issue
// receipts, tax rules and product groups.

test('eBarimt general settings are checked, saved and kept', async ({
  page,
  sales,
  fakes,
  errors,
}) => {
  test.setTimeout(60_000);
  await page.goto('/sales/settings/ebarimt/general');
  await page.getByLabel('PosAPI address').fill(fakes.posApi.url);
  await page.getByLabel('Taxpayer lookup address').fill(fakes.posApi.checkTaxpayerUrl);
  await page.getByLabel('Company name').fill('E2E Shop LLC');
  await page.getByLabel('Merchant tax number').fill('12345678901');
  await page.getByLabel('District code (4 digits)').fill('0101');
  await page.getByLabel('Default classification code (7 digits)').fill('1234567');

  if (!(await page.getByRole('switch', { name: 'Charge VAT' }).isChecked())) {
    await page.getByRole('switch', { name: 'Charge VAT' }).click();
  }

  await page.getByLabel('VAT percent').fill('10');

  if (!(await page.getByRole('switch', { name: 'Charge city tax' }).isChecked())) {
    await page.getByRole('switch', { name: 'Charge city tax' }).click();
  }

  await page.getByLabel('City tax percent').fill('2');
  await expectAccessible(page);
  await saved(page, /ebarimt\/saveSettings/, () =>
    page.getByRole('button', { name: 'Save' }).click(),
  );
  await expect(page.getByText('Settings saved')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('PosAPI address')).toHaveValue(fakes.posApi.url, LOADED);
  await expect(page.getByRole('switch', { name: 'Charge city tax' })).toBeChecked();
  await expect(page.getByLabel('City tax percent')).toHaveValue('2');
  await expect(sales.ebarimt.settings()).resolves.toMatchObject({
    posApiUrl: fakes.posApi.url,
    hasVat: true,
    vatPercent: 10,
    hasCityTax: true,
    cityTaxPercent: 2,
  });

  // The registration number fills the tax number and name, as the tax office knows them.
  await page.getByLabel('Company registration number').fill(TAXPAYER.regNo);
  await page.getByRole('button', { name: 'Look up' }).click();
  await expect(page.getByLabel('Merchant tax number')).toHaveValue(TAXPAYER.tin);
  await expect(page.getByLabel('Company name')).toHaveValue(TAXPAYER.name);

  // City tax off hides its percent; VAT stays on.
  await page.getByRole('switch', { name: 'Charge city tax' }).click();
  await expect(page.getByLabel('City tax percent')).toBeHidden();
  await saved(page, /ebarimt\/saveSettings/, () =>
    page.getByRole('button', { name: 'Save' }).click(),
  );
  await expect(page.getByRole('button', { name: 'Save' })).toBeDisabled();
  await expect(sales.ebarimt.settings()).resolves.toMatchObject({
    merchantTin: TAXPAYER.tin,
    companyName: TAXPAYER.name,
    companyRd: TAXPAYER.regNo,
    hasCityTax: false,
  });

  // The toast sits over the Save bar until it goes.
  await page.mouse.move(0, 0);
  await expect(page.getByText('Settings saved')).toBeHidden(LOADED);

  // A bad tax number and district are named under their fields; nothing is sent.
  const sent: string[] = [];

  page.on('request', (request) => {
    if (request.url().includes('saveSettings')) sent.push(request.url());
  });
  await page.getByLabel('Merchant tax number').fill('123');
  await page.getByLabel('District code (4 digits)').fill('12');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('A tax number has 11 to 14 digits')).toBeVisible();
  await expect(page.getByText('A district code has 4 digits')).toBeVisible();
  // What was typed stays for the member to fix.
  await expect(page.getByLabel('Merchant tax number')).toHaveValue('123');
  expect(sent).toEqual([]);
  expect(errors).toEqual([]);
  await expectAccessible(page);
});

test('eBarimt stages are added, edited and deleted', async ({ page, sales, errors }) => {
  test.setTimeout(60_000);

  const { board } = await pipelineWith(sales, ['New', 'Paid', 'Refunded']);
  const title = `Paid ${unique()}`;

  await page.goto('/sales/settings/ebarimt/stages');
  await page.getByRole('button', { name: 'Add stage' }).first().click();
  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: /^Pipeline:/ }).click();
  await page.getByPlaceholder('Search').fill(board.name);
  await page.getByRole('option', { name: `${board.name} / Retail` }).click();
  await page.getByRole('combobox', { name: 'Stage', exact: true }).click();
  await page.getByRole('option', { name: 'Paid' }).click();
  await page.getByLabel('POS number').fill('7');
  await page.getByRole('button', { name: 'Save' }).click();

  // Back on the list, the new row is there without a reload.
  await expect(page).toHaveURL(/\/ebarimt\/stages$/);
  await expect(page.getByRole('row', { name: title })).toContainText(
    `${board.name} / Retail / Paid · Issue a receipt`,
  );

  await page.getByRole('cell', { name: title }).getByText(title).click();
  await expect(page.getByLabel('POS number')).toHaveValue('7', LOADED);
  await page.getByLabel('Title').fill(`${title} returns`);
  await page.getByRole('combobox', { name: 'On entering the stage' }).click();
  await page.getByRole('option', { name: 'Return the receipts' }).click();
  // A return changes no receipt settings: those fields go.
  await expect(page.getByLabel('POS number')).toBeHidden();
  await page.getByRole('combobox', { name: 'Stage', exact: true }).click();
  await page.getByRole('option', { name: 'Refunded' }).click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/ebarimt\/stages$/);
  await expect(page.getByRole('row', { name: `${title} returns` })).toContainText(
    'Refunded · Return the receipts',
  );
  // Moved to another stage, the old stage's setting is gone, not left beside it.
  await expect(page.getByRole('cell', { name: title, exact: true })).toBeHidden();
  await expect(
    sales.ebarimt.stageConfigs().then((all) => all.filter((one) => one.title.startsWith(title))),
  ).resolves.toEqual([expect.objectContaining({ kind: 'return', stageName: 'Refunded' })]);

  await removeRow(page, `${title} returns`);
  await expect(
    sales.ebarimt.stageConfigs().then((all) => all.some((one) => one.title.startsWith(title))),
  ).resolves.toBe(false);
  expect(errors).toEqual([]);
});

test('eBarimt tax rules are added, edited and deleted', async ({ page, api, sales, errors }) => {
  test.setTimeout(60_000);

  const { stage } = await pipelineWith(sales, ['Paid']);

  const config = await sales.ebarimt.saveStageConfig({
    stageId: stage('Paid')?.id ?? '',
    kind: 'put',
    title: `Paid ${unique()}`,
  });

  const product = await productIn(api, 'Bread');
  const category = await api.productCategories.create({ name: `Bakery ${unique()}` });
  const title = `Zero VAT ${unique()}`;

  await page.goto('/sales/settings/ebarimt/rules');
  await page.getByRole('button', { name: 'Add rule' }).first().click();
  await page.getByLabel('Title').fill(title);

  // Without products or categories the rule is refused under its field.
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Pick products or categories the rule applies to.')).toBeVisible();

  await page.getByRole('combobox', { name: 'Tax type' }).click();
  await page.getByRole('option', { name: '0% VAT' }).click();
  await page.getByLabel('Tax code').fill('305');
  await pick(page, 'Only in these stages', config.title, config.title);
  await pick(page, 'Products', product.name, product.name);
  await pick(page, 'Categories', category.name, category.name);
  await expect(page.getByLabel('Title')).toHaveValue(title);
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/ebarimt\/rules$/);
  await expect(page.getByRole('row', { name: title })).toContainText(
    '0% VAT 305 · 1 products, 1 categories',
  );
  await expect(
    sales.ebarimtRules.list().then((all) => all.find((rule) => rule.title === title)),
  ).resolves.toMatchObject({
    kind: 'vat',
    taxType: 'VAT_ZERO',
    taxCode: '305',
    productIds: [product.id],
    categoryIds: [category.id],
    stageIds: [config.stageId],
  });

  // Made a city tax rule, it keeps its products and stages.
  await openSettingsRow(page, title);
  await expect(page.getByLabel('Tax code')).toHaveValue('305', LOADED);
  await page.getByRole('combobox', { name: 'Kind' }).click();
  await page.getByRole('option', { name: 'City tax' }).click();
  await page.getByLabel('City tax percent').fill('2');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/ebarimt\/rules$/);
  await expect(page.getByRole('row', { name: title })).toContainText(
    'City tax 2% · 1 products, 1 categories',
  );
  await expect(
    sales.ebarimtRules.list().then((all) => all.find((rule) => rule.title === title)),
  ).resolves.toMatchObject({ kind: 'ctax', taxPercent: 2, stageIds: [config.stageId] });

  await removeRow(page, title);
  expect(errors).toEqual([]);
});

test('eBarimt product groups are added, edited and deleted', async ({
  page,
  api,
  sales,
  errors,
}) => {
  test.setTimeout(60_000);

  const main = await productIn(api, 'Phone');
  const sub = await productIn(api, 'Charger');
  const title = `${main.name} + ${sub.name}`;

  await page.goto('/sales/settings/ebarimt/groups');
  await page.getByRole('button', { name: 'Add group' }).first().click();
  await pick(page, 'Main product', main.name, main.name);
  await pick(page, 'Sub product', main.name, main.name);
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('Pick a product other than the main one')).toBeVisible();

  await pick(page, 'Sub product', sub.name, sub.name);
  await page.getByLabel('Order').fill('1');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/ebarimt\/groups$/);
  await expect(page.getByRole('row', { name: title })).toContainText('Active');

  // The count above the list reads as a number of groups: "1 group", "2 groups".
  const count = (await sales.ebarimtGroups.list()).length;

  await expect(page.getByText(/^\d+ groups?$/)).toHaveText(
    count === 1 ? '1 group' : `${String(count)} groups`,
  );

  await openSettingsRow(page, title);
  await expect(page.getByLabel('Order')).toHaveValue('1', LOADED);
  await page.getByRole('switch', { name: 'Active' }).click();
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page).toHaveURL(/\/ebarimt\/groups$/);
  await expect(page.getByRole('row', { name: title })).toContainText('Inactive');
  await expect(
    sales.ebarimtGroups.list().then((all) => all.find((group) => group.mainProductId === main.id)),
  ).resolves.toMatchObject({ subProductId: sub.id, order: 1, active: false });

  await removeRow(page, title);
  expect(errors).toEqual([]);
});
