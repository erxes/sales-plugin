import { expectAccessible, openPanelTab, unique } from './fixtures.ts';
import {
  ebarimtOn,
  expect,
  expectMnt,
  filterByNumber,
  LOADED,
  paidDeal,
  paidOrder,
  pipelineWith,
  productIn,
  receiptsOf,
  test,
  tillReceipt,
} from './integrations.ts';

// eBarimt receipts: issued for a deal entering a stage, sent again and returned through PosAPI;
// a POS order's, which its till issued at the shop's PosAPI and pushed with it, listed beside them.

test('a refused receipt shows why, and sending it again tries once more', async ({
  page,
  api,
  sales,
  fakes,
  errors,
}) => {
  await expectMnt(api);
  await ebarimtOn(api, sales, fakes.posApi);

  fakes.posApi.control.refuse = true;

  const deal = await paidDeal(api, sales);
  const [failed] = await receiptsOf(sales, deal.id);

  expect(failed).toMatchObject({ status: 'failed', error: expect.any(String) });

  await page.goto('/sales/ebarimt/receipts');
  await filterByNumber(page, deal.number);

  const row = page.getByRole('row', { name: deal.number });

  await expect(row).toContainText('Failed');
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('Failed 1');
  await row.getByText(deal.number, { exact: true }).first().click();

  const sheet = page.getByRole('dialog', { name: deal.number });

  await expect(sheet.getByText(failed?.error ?? '', { exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Send again' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();

  // Still refused: it stays failed, with its reason and the button to try again.
  await expect
    .poll(async () => (await sales.ebarimt.receipt({ id: failed?.id ?? '' })).updatedAt)
    .not.toEqual(failed?.updatedAt);
  await expect(sheet.getByRole('button', { name: 'Send again' })).toBeEnabled();
  await expect(sheet.getByText(failed?.error ?? '', { exact: true })).toBeVisible();
  await sheet.getByRole('button', { name: 'Close' }).click();
  await expect(row).toContainText('Failed');
  expect(errors).toEqual([]);

  // The reason reads clearly in the sheet.
  await row.getByText(deal.number, { exact: true }).first().click();
  await expect(sheet.getByText(failed?.error ?? '', { exact: true })).toBeVisible();
  await expectAccessible(page);
});

test('the receipts list narrows by status, source and date', async ({
  page,
  sales,
  pluginURL,
  errors,
}) => {
  const pos = await sales.pos.create({ name: `Cafe ${unique()}`, issueEbarimt: true });
  const number = `E2E-${unique()}`;

  // The till's PosAPI refused it: the till pushed it failed, with why.
  const orderId = await paidOrder(page, pluginURL, pos, {
    number,
    receipts: [tillReceipt({ status: 'failed', error: 'Merchant not registered' })],
  });

  await expect(receiptsOf(sales, orderId)).resolves.toMatchObject([{ status: 'failed' }]);

  await page.goto('/sales/ebarimt/receipts');
  await filterByNumber(page, number);

  const row = page.getByRole('row', { name: number });
  const totals = page.getByRole('region', { name: 'Totals' });

  /** Adds `field` = `value` to the filters, checks what shows, and takes it off again. */
  const narrow = async (field: string, value: RegExp, shown: boolean) => {
    await page.getByRole('button', { name: 'Filter', exact: true }).click();
    await page.getByRole('option', { name: field, exact: true }).click();
    await page.getByRole('option', { name: value }).click();
    await page.keyboard.press('Escape');

    if (shown) await expect(row).toBeVisible();
    else await expect(row).toBeHidden();

    await expect(totals).toContainText(shown ? 'Failed 1' : 'Failed 0');
    await page.getByRole('button', { name: `Remove ${field} filter` }).click();
    await expect(row).toBeVisible();
  };

  await expect(row).toBeVisible();
  await expect(row).toContainText('POS order');
  await narrow('Status', /^Issued$/, false);
  await narrow('Status', /^Failed$/, true);
  await narrow('Source', /^Deal$/, false);
  await narrow('Source', /^POS order$/, true);
  await narrow('Date', /7 days/, true);
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('a POS till’s receipt lists as issued, and only the till sends it again or returns it', async ({
  page,
  sales,
  pluginURL,
  errors,
}) => {
  const pos = await sales.pos.create({ name: `Cafe ${unique()}`, issueEbarimt: true });
  const number = `E2E-${unique()}`;
  const billId = `till-bill-${unique()}`;

  const orderId = await paidOrder(page, pluginURL, pos, {
    number,
    receipts: [
      tillReceipt({
        status: 'success',
        billId,
        billDate: '2026-11-14 10:00:00',
        lottery: 'AB 12345678',
        qrData: 'qr-till',
      }),
    ],
  });

  await expect(receiptsOf(sales, orderId)).resolves.toMatchObject([
    { status: 'success', issuer: 'till', billId },
  ]);

  await page.goto('/sales/ebarimt/receipts');
  await filterByNumber(page, number);

  const row = page.getByRole('row', { name: billId });

  await expect(row).toContainText('POS order');
  await expect(row).toContainText('5,000.00');
  await expect(row).toContainText('Issued');
  await row.getByText(billId).click();

  const sheet = page.getByRole('dialog', { name: billId });

  await expect(sheet.getByText('AB 12345678', { exact: true })).toBeVisible();
  await expect(
    sheet.getByText('Issued by the POS till: send it again or return it there'),
  ).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Return receipt' })).toBeHidden();
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('a deal’s receipt is opened and returned', async ({ page, api, sales, fakes, errors }) => {
  await expectMnt(api);
  await ebarimtOn(api, sales, fakes.posApi);

  const deal = await paidDeal(api, sales);
  const [receipt] = await receiptsOf(sales, deal.id);

  expect(receipt).toMatchObject({ status: 'success', totalAmount: 500_000 });
  expect(fakes.posApi.puts).toMatchObject([{ totalAmount: 5000, totalVAT: 454.55 }]);

  const billId = receipt?.billId ?? '';

  await page.goto('/sales/ebarimt/receipts');
  await filterByNumber(page, deal.number);

  // Returned, the bill gets a second row, its return's: this is the sale's.
  const row = page.getByRole('row', { name: billId }).filter({ hasText: deal.number });

  await expect(row).toContainText('5,000.00');
  await expect(row).toContainText('454.55');
  await expect(row).toContainText('Issued');
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText(
    /^Issued 1: \D*5,000\.00, VAT \D*454\.55, city tax \D*0\.00 · Returned 0: \D*0\.00 · Failed 0$/,
  );
  await expectAccessible(page);

  await row.getByText(billId).click();

  const sheet = page.getByRole('dialog', { name: billId });

  await expect(sheet.getByText('AB 12345678', { exact: true })).toBeVisible();
  await expect(sheet).toContainText('Person');
  await expectAccessible(page);

  await sheet.getByRole('button', { name: 'Return receipt' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();

  // The receipt reads inactive with its return, in the sheet and the list, without a reload.
  await expect(sheet.getByText('Inactive', { exact: true })).toBeVisible();
  await expect(sheet.getByRole('heading', { name: 'Returns' })).toBeVisible();
  await expect(sheet.getByRole('button', { name: 'Return receipt' })).toBeHidden();
  expect(fakes.posApi.returns).toEqual([{ id: billId, date: '2026-11-14 10:00:00' }]);
  await expectAccessible(page);
  await sheet.getByRole('button', { name: 'Close' }).click();

  await expect(page.getByRole('row', { name: 'Return' })).toContainText('-');
  await expect(row).toContainText('Inactive');
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('Returned 1');
  expect(errors).toEqual([]);
});

test('a receipt PosAPI missed is sent again once it is back', async ({
  page,
  api,
  sales,
  fakes,
  errors,
}) => {
  await expectMnt(api);
  await ebarimtOn(api, sales, fakes.posApi);

  fakes.posApi.control.down = true;

  const deal = await paidDeal(api, sales);

  await expect(receiptsOf(sales, deal.id)).resolves.toMatchObject([{ status: 'failed' }]);

  await page.goto('/sales/ebarimt/receipts');
  await filterByNumber(page, deal.number);

  const row = page.getByRole('row', { name: deal.number });

  await expect(row).toContainText('Failed');
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('Failed 1');
  await row.getByText(deal.number, { exact: true }).first().click();

  const sheet = page.getByRole('dialog', { name: deal.number });

  await expect(sheet.getByRole('button', { name: 'Send again' })).toBeVisible();
  await expectAccessible(page);

  fakes.posApi.control.down = false;
  await sheet.getByRole('button', { name: 'Send again' }).click();
  await page.getByRole('button', { name: 'Confirm' }).click();

  // Issued, the receipt shows its bill in the sheet, the list and the totals.
  await expect
    .poll(async () => (await receiptsOf(sales, deal.id)).map((one) => one.status), LOADED)
    .toEqual(['success']);

  const [issued] = await receiptsOf(sales, deal.id);

  const issuedSheet = page.getByRole('dialog', { name: issued?.billId ?? '' });

  await expect(issuedSheet).toContainText('Issued');
  await issuedSheet.getByRole('button', { name: 'Close' }).click();
  await expect(page.getByRole('row', { name: issued?.billId ?? '' })).toContainText('Issued');
  await expect(page.getByRole('region', { name: 'Totals' })).toContainText('Failed 0');
  expect(fakes.posApi.puts).toHaveLength(1);
  expect(errors).toEqual([]);
});

test("a deal entering an eBarimt stage gets a receipt, shown on the deal's eBarimt tab", async ({
  page,
  api,
  sales,
  fakes,
  errors,
}) => {
  await ebarimtOn(api, sales, fakes.posApi);

  const { stage } = await pipelineWith(sales, ['New', 'Paid']);
  const product = await productIn(api, 'Desk');

  await sales.ebarimt.saveStageConfig({
    stageId: stage('Paid')?.id ?? '',
    kind: 'put',
    title: `Paid ${unique()}`,
  });

  const deal = await sales.deals.create({
    stageId: stage('New')?.id ?? '',
    name: `Desk ${unique()}`,
    lines: [{ productId: product.id, quantity: 2, unitPrice: 150_000 }],
  });

  await sales.deals.move({ id: deal.id, stageId: stage('Paid')?.id ?? '' });

  const receiptOf = async () =>
    (await sales.ebarimt.receipts({ contentType: 'deal', contentId: deal.id })).items;

  await expect
    .poll(async () => (await receiptOf()).map((one) => one.status), LOADED)
    .toEqual([expect.stringMatching(/success|failed/)]);

  const [receipt] = await receiptOf();
  const status = receipt?.status === 'success' ? 'Issued' : 'Failed';

  await page.goto(`/sales/deal/${deal.id}`);

  const panel = page.locator('main');

  await openPanelTab(panel, 'eBarimt');

  const link = panel.getByRole('link', { name: status });

  await expect(link).toBeVisible(LOADED);
  await expectAccessible(page);
  await link.click();
  await expect(page).toHaveURL(
    new RegExp(`/sales/ebarimt/receipts\\?receipt=${receipt?.id ?? ''}`),
  );
  await expect(page.getByRole('dialog').getByText(status, { exact: true })).toBeVisible(LOADED);
  expect(errors).toEqual([]);
});
