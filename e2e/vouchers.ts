import type { Locator, Page } from '@playwright/test';
import type { Client } from '@sales/api';
import { filterBy, panelOf, settle } from './deals.ts';
import { type coreClient, openPanelTab, openRow } from './fixtures.ts';

// What the voucher specs share: campaigns and vouchers made through the plugin's client, a deal
// for a customer in a pipeline that can win it, and the pages that show a voucher.

type Terms = Partial<Parameters<Client['voucherCampaigns']['create']>[0]>;

/** A discount campaign giving 10% off any sale, unless `terms` say otherwise. */
export const discountCampaign = (sales: Client, title: string, terms: Terms = {}) =>
  sales.voucherCampaigns.create({
    title,
    voucherType: 'discount',
    kind: 'percent',
    value: 10,
    ...terms,
  });

/** Gives the customer one voucher of the campaign by hand, as a member does; its id. */
export const giveTo = async (sales: Client, campaignId: string, customerId: string) => {
  const { issued } = await sales.vouchers.issue({
    campaignId,
    ownerType: 'customer',
    ownerIds: [customerId],
  });

  return issued[0] ?? '';
};

/** A customer of core's, named "<first> <tag>" as its contacts list them. */
export const customerIn = async (
  api: ReturnType<typeof coreClient>,
  firstName: string,
  tag: string,
) => {
  const { id } = await api.customers.create({ firstName, lastName: tag });

  return { id, name: `${firstName} ${tag}` };
};

/** A deal for the customer of one chair at MNT 400.00, in Lead of a pipeline whose Won wins it. */
export const dealFor = async (
  api: ReturnType<typeof coreClient>,
  sales: Client,
  tag: string,
  customerId: string,
) => {
  const chair = await api.products.create({ kind: 'goods', name: `Chair ${tag}`, price: 40_000 });
  const board = await sales.boards.create({ name: `Board ${tag}` });

  const pipeline = await sales.pipelines.create({
    boardId: board.id,
    name: `Pipe ${tag}`,
    stages: [{ name: 'Lead' }, { name: 'Won', probability: 'won' }],
  });

  const [lead] = (await sales.pipelines.get({ id: pipeline.id })).stages;

  const deal = await sales.deals.create({
    stageId: lead?.id ?? '',
    name: `Deal ${tag}`,
    customerId,
    lines: [{ productId: chair.id, quantity: 1 }],
  });

  return { ...deal, pipelineId: pipeline.id };
};

/** The amount after `label` in a list of figures: the totals bar or the breakdown. */
export const figure = (within: Locator, label: string) =>
  within
    .getByRole('term')
    .filter({ hasText: new RegExp(`^${label}$`) })
    .locator('xpath=following-sibling::dd[1]');

/**
 * Searches the open picker `label` names for `name` and picks that one. The plugin's pickers
 * match loosely, ids too, so others can stay listed beside it.
 */
export const pickFound = async (page: Page, label: string, name: string) => {
  const picker = page.getByRole('dialog', { name: label, exact: true });

  await picker.getByRole('combobox').fill(name);
  await settle(page);
  await picker.getByRole('option', { name, exact: true }).click();
};

/** The deal's vouchers picker in its totals bar, open. */
export const voucherChoices = async (page: Page) => {
  await panelOf(page).getByRole('button', { name: 'Pick a voucher' }).click();

  return page.getByRole('dialog', { name: 'Pick a voucher' }).getByRole('option');
};

/** The voucher's steps in its panel, oldest first, each naming who took it. */
export const historyOf = (panel: Locator, who: string) =>
  panel.getByRole('list').filter({ hasText: who }).getByRole('listitem');

/** The vouchers page, narrowed by its filter bar's search. */
export const openVouchers = async (page: Page, search: string) => {
  await page.goto('/sales/loyalty/vouchers');
  await filterBy(page, 'Search', search);
};

/** The customer's Vouchers tab, from core's contacts list narrowed to `search`. */
export const openVouchersTab = async (page: Page, customer: string, search: string) => {
  await page.goto('/contacts/customers');
  await filterBy(page, 'Search', search);
  await openRow(page, customer);
  await openPanelTab(panelOf(page), 'Vouchers');
};
