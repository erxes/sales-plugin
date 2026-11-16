import { expect, expectAccessible, pageAction, test, unique } from './fixtures.ts';

// Both colour schemes share one organisation, so the settings test saves the same values in each.
const SETTINGS = {
  posApiUrl: 'http://127.0.0.1:7080',
  companyName: 'E2E Shop LLC',
  merchantTin: '12345678901',
  districtCode: '0101',
  classificationCode: '1234567',
};

test('general settings are saved and kept', async ({ page, sales, errors }) => {
  await page.goto('/sales/settings/ebarimt/general');
  await page.getByLabel('PosAPI address').fill(SETTINGS.posApiUrl);
  await page.getByLabel('Company name').fill(SETTINGS.companyName);
  await page.getByLabel('Merchant tax number').fill(SETTINGS.merchantTin);
  await page.getByLabel('District code (4 digits)').fill(SETTINGS.districtCode);
  await page.getByLabel('Default classification code (7 digits)').fill(SETTINGS.classificationCode);
  // The other colour scheme may have saved the same values: a new lookup address keeps Save on.
  await page.getByLabel('Taxpayer lookup address').fill(`http://127.0.0.1:7081/${unique()}`);
  await expectAccessible(page);

  const saved = page.waitForResponse((response) => /ebarimt\/saveSettings/.test(response.url()));

  await page.getByRole('button', { name: 'Save' }).click();
  expect((await saved).ok()).toBe(true);

  await page.reload();
  await expect(page.getByLabel('Company name')).toHaveValue(SETTINGS.companyName);
  await expect(page.getByLabel('District code (4 digits)')).toHaveValue(SETTINGS.districtCode);
  await expect(sales.ebarimt.settings()).resolves.toMatchObject(SETTINGS);
  expect(errors).toEqual([]);
});

test('a stage is set to issue receipts', async ({ page, sales, errors }) => {
  const board = `Board ${unique()}`;
  const title = `Paid ${unique()}`;
  const created = await sales.boards.create({ name: board });

  await sales.pipelines.create({
    boardId: created.id,
    name: 'Retail',
    stages: [{ name: 'New' }, { name: 'Paid', probability: 'won' }],
  });
  await page.goto('/sales/settings/ebarimt/stages');
  await pageAction(page, 'Add stage').click();

  await expect(page).toHaveURL(/\/new$/);

  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: /^Pipeline:/ }).click();
  await page.getByPlaceholder('Search').fill(board);
  await page.getByRole('option', { name: `${board} / Retail` }).click();
  await page.getByRole('combobox', { name: 'Stage', exact: true }).click();
  await page.getByRole('option', { name: 'Paid' }).click();
  await page.getByLabel('POS number').fill('7');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText(title)).toBeVisible();
  await expect(sales.ebarimt.stageConfigs()).resolves.toContainEqual(
    expect.objectContaining({ title, kind: 'put', stageName: 'Paid', overrides: { posNo: '7' } }),
  );
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('a VAT-free rule is added for a category', async ({ page, api, sales, errors }) => {
  const category = await api.productCategories.create({ name: `Books ${unique()}` });
  const title = `Books VAT-free ${unique()}`;

  await page.goto('/sales/settings/ebarimt/rules');
  await pageAction(page, 'Add rule').click();

  await expect(page).toHaveURL(/\/new$/);

  await page.getByLabel('Title').fill(title);
  await page.getByRole('button', { name: /^Categories:/ }).click();
  await page.getByPlaceholder('Search').fill(category.name);
  await page.getByRole('option', { name: category.name }).click();
  await page.getByLabel('Title').click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText(title)).toBeVisible();
  await expect(sales.ebarimtRules.list()).resolves.toContainEqual(
    expect.objectContaining({
      title,
      kind: 'vat',
      taxType: 'VAT_FREE',
      categoryIds: [category.id],
    }),
  );
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('the receipts page lists receipts with their totals', async ({ page, errors }) => {
  await page.goto('/sales/ebarimt/receipts');
  await expect(
    page.getByRole('navigation', { name: 'breadcrumb' }).locator('[aria-current="page"]'),
  ).toHaveText('Receipts');
  await expect(page.getByRole('region', { name: 'Totals' })).toBeVisible();
  await expect(page.getByRole('columnheader', { name: 'Bill id' })).toBeVisible();
  await expectAccessible(page);

  await page.getByRole('button', { name: 'Filter', exact: true }).click();
  await page.getByRole('option', { name: 'Status' }).click();
  await page.getByRole('option', { name: 'Failed' }).click();
  await expect(page).toHaveURL(/failed/);
  expect(errors).toEqual([]);
});
