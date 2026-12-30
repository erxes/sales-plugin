import { OWNER } from './owner.ts';
import { expectAccessible, openPanelTab, pageAction, unique } from './fixtures.ts';
import { openTab } from './settings.ts';
import {
  choose,
  expect,
  filterBy,
  money,
  openDeal,
  openIn,
  panelOf,
  rowOf,
  settle,
  test,
} from './deals.ts';
import {
  customerIn,
  dealFor,
  discountCampaign,
  figure,
  giveTo,
  historyOf,
  openVouchers,
  openVouchersTab,
  pickFound,
  voucherChoices,
} from './vouchers.ts';

// Loyalty vouchers in the browser: a campaign set up in settings, a voucher given to a customer
// from the vouchers page, and one picked on a deal, which uses it once won. Each change shows on
// the pages that list the voucher, and a voucher the deal can't take is never picked.

const owner = `${OWNER.firstName} ${OWNER.lastName}`;

test('a discount campaign is set up in settings and lists', async ({ page, sales, errors }) => {
  const title = `Ten off ${unique()}`;

  await page.goto('/sales/settings/boards');
  await page.getByRole('link', { name: 'Voucher campaigns' }).click();
  await expect(page).toHaveURL(/\/sales\/settings\/loyalty\/vouchers$/);
  await expectAccessible(page);
  await pageAction(page, 'Add campaign').click();
  await page.getByRole('textbox', { name: 'Title' }).fill(title);
  await openTab(page, 'What it gives');
  await page.getByRole('button', { name: /^Voucher type:/ }).click();
  await choose(page, 'Discount', true);
  await page.getByRole('button', { name: /^Discount kind:/ }).click();
  await choose(page, 'Percent off', true);
  await page.getByRole('spinbutton', { name: 'Percent' }).fill('10');
  await expectAccessible(page);
  await page.getByRole('button', { name: 'Save', exact: true }).click();

  // Saved, the list says what its vouchers give and that it gave none yet.
  await expect(page).toHaveURL(/\/sales\/settings\/loyalty\/vouchers$/);
  await expect(page.getByRole('row', { name: title })).toContainText(
    '−10% · 0 given, 0 used · Active',
  );
  await expectAccessible(page);
  await expect(sales.voucherCampaigns.list({ search: title })).resolves.toMatchObject({
    items: [{ title, status: 'active', voucherType: 'discount', kind: 'percent', value: 10 }],
  });
  expect(errors).toEqual([]);
});

test('a customer is given a voucher from the vouchers page', async ({
  page,
  api,
  sales,
  errors,
}) => {
  const tag = unique();
  const campaign = await discountCampaign(sales, `Welcome ${tag}`);
  const customer = await customerIn(api, 'Gia', tag);
  const panel = panelOf(page);

  await page.goto('/sales/deals');
  await page.getByRole('link', { name: 'Vouchers', exact: true }).click();
  await pageAction(page, 'Give vouchers').click();
  await panel.getByRole('button', { name: /Campaign: / }).click();
  await pickFound(page, 'Campaign', campaign.title);
  await panel.getByRole('button', { name: /Owners: / }).click();
  await pickFound(page, 'Owners', customer.name);
  await page.keyboard.press('Escape');
  await expect(panel.getByRole('button', { name: /Owners: / })).toContainText(customer.name);
  await expectAccessible(page);
  await panel.getByRole('button', { name: 'Give', exact: true }).click();

  // The one voucher given takes the draft's place: what it gives, whose it is, its history.
  await expect(panel.getByRole('heading', { name: campaign.title })).toBeVisible();
  await expect(panel.getByText('Unused', { exact: true })).toBeVisible();
  await expect(figure(panel, 'What it gives')).toHaveText('−10%');
  await expect(panel.getByRole('link', { name: customer.name })).toBeVisible();
  await expect(historyOf(panel, owner)).toHaveText([new RegExp(`^Given.*${owner}`)]);
  await expectAccessible(page);
  await panel.getByRole('button', { name: 'Close', exact: true }).click();

  // The list has it, unused, under its owner.
  await filterBy(page, 'Search', tag);
  await expect(rowOf(page, campaign.title).getByRole('cell', { name: 'Unused' })).toBeVisible();
  await expect(rowOf(page, campaign.title)).toContainText(customer.name);
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('a voucher picked on a deal comes off its total and is used once it is won', async ({
  page,
  api,
  sales,
  errors,
}) => {
  const tag = unique();
  const customer = await customerIn(api, 'Vera', tag);
  const campaign = await discountCampaign(sales, `Ten off ${tag}`);
  const voucherId = await giveTo(sales, campaign.id, customer.id);
  const deal = await dealFor(api, sales, tag, customer.id);
  const panel = panelOf(page);

  await openIn(page, deal.pipelineId, 'Board');
  await openDeal(page, deal.name);
  await openPanelTab(panel, 'Products');
  await expect(figure(panel, 'Total')).toHaveText(money(40_000));
  await voucherChoices(page);
  await settle(page);
  await expectAccessible(page);
  await choose(page, `${campaign.title} −10%`);

  // Its 10% comes off the total; the voucher shows beside it, with a way to take it off.
  await expect(figure(panel, 'Total')).toHaveText(money(36_000));
  await expect(panel.getByRole('button', { name: 'Take the voucher off' })).toBeVisible();
  await expect.poll(() => sales.deals.get({ id: deal.id })).toMatchObject({ totalAmount: 36_000 });
  await expectAccessible(page);

  // Won from its Detail, the deal uses it: it stays on the deal, used, with no way to take it off.
  await openPanelTab(panel, 'Detail');
  await panel.getByRole('button', { name: 'Won', exact: true }).click();
  await expect(panel.getByText(/^Won .*ago|^Won now/)).toBeVisible();
  await openPanelTab(panel, 'Products');
  await expect(panel.getByText('Used', { exact: true })).toBeVisible();
  await expect(panel.getByRole('button', { name: 'Take the voucher off' })).toHaveCount(0);
  await expect(figure(panel, 'Total')).toHaveText(money(36_000));
  await expect.poll(async () => (await sales.vouchers.get({ id: voucherId })).state).toBe('used');
  await expectAccessible(page);

  // The vouchers page and the customer's Vouchers tab read it used.
  await openVouchers(page, tag);
  await expect(rowOf(page, campaign.title).getByRole('cell', { name: 'Used' })).toBeVisible();
  await expectAccessible(page);
  await openVouchersTab(page, customer.name, tag);

  const used = panel.getByRole('link', { name: `${campaign.title} −10% Used` });

  await expect(used).toBeVisible();
  await expectAccessible(page);
  await used.click();

  // Opened from there, its history has each step: given, held on the deal, used when won.
  await expect(historyOf(panel, owner)).toHaveText([/^Given/, /^Held on a sale/, /^Used/]);
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('a deal’s breakdown says what its voucher takes off', async ({ page, api, sales, errors }) => {
  const tag = unique();
  const customer = await customerIn(api, 'Ida', tag);
  const campaign = await discountCampaign(sales, `Spread ${tag}`);
  const voucherId = await giveTo(sales, campaign.id, customer.id);
  const deal = await dealFor(api, sales, tag, customer.id);
  const panel = panelOf(page);
  const breakdown = page.getByRole('dialog');

  await sales.vouchers.setOnDeal({ dealId: deal.id, voucherId });
  await openIn(page, deal.pipelineId, 'Board');
  await openDeal(page, deal.name);
  await openPanelTab(panel, 'Products');
  await panel.getByRole('button', { name: 'Breakdown' }).click();
  await expect(figure(breakdown, 'Subtotal')).toHaveText(money(40_000));
  await expect(figure(breakdown, 'Vouchers')).toHaveText(money(-4_000));
  await expect(figure(breakdown, 'Total')).toHaveText(money(36_000));
  await settle(page);
  await expectAccessible(page);
  expect(errors).toEqual([]);
});

test('a deal offers only its customer’s working vouchers, and locks one it can’t take', async ({
  page,
  api,
  sales,
  errors,
}) => {
  const tag = unique();
  const customer = await customerIn(api, 'Rosa', tag);
  const other = await customerIn(api, 'Otto', tag);
  const theirs = await discountCampaign(sales, `Theirs ${tag}`);
  const ended = await discountCampaign(sales, `Ended ${tag}`);
  const restrictions = { minimumSpend: 10_000_000 };
  const bigSpend = await discountCampaign(sales, `Big spend ${tag}`, { restrictions });
  const deal = await dealFor(api, sales, tag, customer.id);

  await giveTo(sales, theirs.id, other.id);
  await giveTo(sales, bigSpend.id, customer.id);

  const lapsed = await giveTo(sales, ended.id, customer.id);

  // The campaign ended yesterday, and its vouchers with no end of their own with it.
  await sales.voucherCampaigns.update({ id: ended.id, endDate: new Date(Date.now() - 86_400_000) });
  await expect(sales.vouchers.get({ id: lapsed })).resolves.toMatchObject({ state: 'expired' });
  await openIn(page, deal.pipelineId, 'Board');
  await openDeal(page, deal.name);
  await openPanelTab(panelOf(page), 'Products');

  // The MNT 400.00 deal is under the minimum spend: that voucher is locked, saying why. Another
  // customer's voucher and an expired one aren't offered at all.
  const choices = await voucherChoices(page);
  const locked = choices.filter({ hasText: bigSpend.title });

  await expect(locked).toBeDisabled();
  await expect(locked).toContainText('This voucher requires a minimum spend of');
  await expect(choices).toHaveCount(1);
  await expect(choices.filter({ hasText: theirs.title })).toHaveCount(0);
  await expect(choices.filter({ hasText: ended.title })).toHaveCount(0);
  await settle(page);
  await expectAccessible(page);

  // The reason gives the spend in money, as the deal's own amounts read.
  await expect(locked).toContainText(money(restrictions.minimumSpend));
  expect(errors).toEqual([]);
});
