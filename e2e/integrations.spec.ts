import { expectAccessible, unique } from './fixtures.ts';
import { expect, LOADED, pipelineWith, removeRow, saved, test } from './integrations.ts';

// eBarimt's settings pages: how the organisation's receipts are built and the stages that issue
// receipts. Tax rules and product groups are core's.

test('eBarimt general settings are checked, saved and kept', async ({
  page,
  sales,
  fakes,
  errors,
}) => {
  await page.goto('/sales/settings/ebarimt/general');
  await page.getByLabel('Taxpayer lookup address').fill(fakes.posApi.checkTaxpayerUrl);
  await page.getByLabel('Deal property: registration number').fill('regNo');

  if (!(await page.getByRole('switch', { name: 'Email the receipt to the buyer' }).isChecked())) {
    await page.getByRole('switch', { name: 'Email the receipt to the buyer' }).click();
  }

  await expectAccessible(page);
  await saved(page, /ebarimt\/saveSettings/, () =>
    page.getByRole('button', { name: 'Save' }).click(),
  );
  await expect(page.getByText('Settings saved')).toBeVisible();

  await page.reload();
  await expect(page.getByLabel('Taxpayer lookup address')).toHaveValue(
    fakes.posApi.checkTaxpayerUrl,
    LOADED,
  );
  await expect(page.getByRole('switch', { name: 'Email the receipt to the buyer' })).toBeChecked();
  await expect(sales.ebarimt.settings()).resolves.toMatchObject({
    checkTaxpayerUrl: fakes.posApi.checkTaxpayerUrl,
    sendEmail: true,
    buyer: { regNoField: 'regNo' },
  });

  // The toast sits over the Save bar until it goes.
  await page.mouse.move(0, 0);
  await expect(page.getByText('Settings saved')).toBeHidden(LOADED);

  // A bad address is named under its field; nothing is sent.
  const sent: string[] = [];

  page.on('request', (request) => {
    if (request.url().includes('saveSettings')) sent.push(request.url());
  });
  await page.getByLabel('Taxpayer lookup address').fill('not an address');
  await page.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByText('A full address, such as http://localhost:7080')).toBeVisible();
  // What was typed stays for the member to fix.
  await expect(page.getByLabel('Taxpayer lookup address')).toHaveValue('not an address');
  expect(sent).toEqual([]);
  expect(errors).toEqual([]);
  await expectAccessible(page);
});

test('eBarimt stages are added, edited and deleted', async ({ page, sales, errors }) => {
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
  // The switch starts at the organisation's setting, which the test above turns on: the stage
  // flips it.
  const sendEmail = page.getByRole('switch', { name: 'Email the receipt to the buyer' });
  const inherited = await sendEmail.isChecked();

  await sendEmail.click();
  await page.getByRole('button', { name: 'Save' }).click();

  // Back on the list, the new row is there without a reload.
  await expect(page).toHaveURL(/\/ebarimt\/stages$/);
  await expect(page.getByRole('row', { name: title })).toContainText(
    `${board.name} / Retail / Paid · Issue a receipt`,
  );

  await page.getByRole('cell', { name: title }).getByText(title).click();
  await expect(sendEmail).toBeChecked({ ...LOADED, checked: !inherited });
  await page.getByLabel('Title').fill(`${title} returns`);
  await page.getByRole('combobox', { name: 'On entering the stage' }).click();
  await page.getByRole('option', { name: 'Return the receipts' }).click();
  // A return changes no receipt settings: those fields go.
  await expect(sendEmail).toBeHidden();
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

test('eBarimt tax rules and product groups open core’s, which tax sales’ receipts too', async ({
  page,
  errors,
}) => {
  await page.goto('/sales/settings/ebarimt/general');
  await page.getByRole('link', { name: 'Tax rules' }).click();
  await expect(page).toHaveURL(/\/settings\/integrations\/ebarimt\?tab=product-rules$/);

  await page.goto('/sales/settings/ebarimt/general');
  await page.getByRole('link', { name: 'Product groups' }).click();
  await expect(page).toHaveURL(/\/settings\/integrations\/ebarimt\?tab=product-groups$/);
  expect(errors).toEqual([]);
});
