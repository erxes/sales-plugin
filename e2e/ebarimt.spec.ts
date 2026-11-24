import { answerTo, expect, expectAccessible, pageAction, test, unique } from './fixtures.ts';

test('general settings are saved and kept', async ({ page, sales, errors }) => {
  // Both colour schemes share one organisation: each saves its own address.
  const lookup = `http://127.0.0.1:7081/${unique()}`;

  await page.goto('/sales/settings/ebarimt/general');
  // The merchant and its PosAPI are core's eBarimt configs now.
  await expect(page.getByRole('link', { name: 'Manage in Settings › eBarimt' })).toHaveAttribute(
    'href',
    '/settings/integrations/ebarimt',
  );
  await page.getByLabel('Taxpayer lookup address').fill(lookup);
  await expectAccessible(page);

  const saved = answerTo(page, 'ebarimt/saveSettings');

  await page.getByRole('button', { name: 'Save' }).click();
  await saved;

  await page.reload();
  await expect(page.getByLabel('Taxpayer lookup address')).toHaveValue(lookup);
  await expect(sales.ebarimt.settings()).resolves.toMatchObject({ checkTaxpayerUrl: lookup });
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
  // The switch starts at the organisation's setting, which other specs change: the stage flips it.
  const sendEmail = page.getByRole('switch', { name: 'Email the receipt to the buyer' });
  const inherited = await sendEmail.isChecked();

  await sendEmail.click();
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save' }).click();

  await expect(page.getByText(title)).toBeVisible();
  await expect(sales.ebarimt.stageConfigs()).resolves.toContainEqual(
    expect.objectContaining({
      title,
      kind: 'put',
      stageName: 'Paid',
      overrides: { sendEmail: !inherited },
    }),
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
