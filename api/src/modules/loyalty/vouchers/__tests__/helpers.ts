import { vi } from 'vite-plus/test';
import type { clientAs } from '#/test/client.ts';
import { addCustomer } from '#/test/fake-core.ts';

// What the voucher tests share: campaigns that give vouchers, owners and the vouchers given to
// them, and a clock to give them at another time.

export const day = 24 * 60 * 60 * 1000;
export const now = Date.now();

export type Client = ReturnType<typeof clientAs>;

export type CampaignInput = Parameters<Client['voucherCampaigns']['create']>[0];

/** A campaign giving vouchers that take 10% off, from now on with no end; `fields` change it. */
export const discountCampaign = (fields: Partial<CampaignInput> = {}): CampaignInput => ({
  title: 'Birthday',
  voucherType: 'discount',
  kind: 'percent',
  value: 10,
  ...fields,
});

/** A campaign giving vouchers worth two free units of `bonusProductId`; `fields` change it. */
export const bonusCampaign = (fields: Partial<CampaignInput> = {}): CampaignInput => ({
  title: 'Free coffee',
  voucherType: 'bonus',
  bonusProductId: 'product-coffee',
  bonusCount: 2,
  ...fields,
});

/** A new customer of the organisation, in core. */
export const customerIn = (orgId: string, firstName = 'Bat') => addCustomer(orgId, { firstName });

type IssueInput = Parameters<Client['vouchers']['issue']>[0];

/** One voucher of the campaign for each customer, as a member gives them. */
export const issueTo = (
  client: Client,
  campaignId: string,
  ownerIds: string[],
  fields: Partial<IssueInput> = {},
) => client.vouchers.issue({ campaignId, ownerType: 'customer', ownerIds, ...fields });

/**
 * A new customer holding one voucher of a new campaign: `discountCampaign` with `fields`.
 * `voucher` is the row as `vouchers.get` reads it.
 */
export const voucherFor = async (
  client: Client,
  orgId: string,
  fields: Partial<CampaignInput> = {},
) => {
  const customer = customerIn(orgId);
  const campaign = await client.voucherCampaigns.create(discountCampaign(fields));
  const { issued } = await issueTo(client, campaign.id, [customer.id]);
  const voucher = await client.vouchers.get({ id: issued[0] ?? '' });

  return { customer, campaign, voucher };
};

/** Runs `work` with the clock at `at`, then puts it back: vouchers given then expire by now. */
export const atTime = async <T>(at: Date, work: () => Promise<T>) => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(at);

  try {
    return await work();
  } finally {
    vi.useRealTimers();
  }
};

/** Within a minute of `expected`: what the API stamped with its clock while a test ran. */
export const near = (actual: Date | null | undefined, expected: number) =>
  actual !== null && actual !== undefined && Math.abs(actual.getTime() - expected) < 60_000;
