import type { clientAs } from '#/test/client.ts';
import { pipelineWith } from '#/test/client.ts';
import { addCustomer, addProduct } from '#/test/fake-core.ts';

// What the coupon tests share: running campaigns, their codes, and a deal to use them on.

export const day = 24 * 60 * 60 * 1000;
export const now = Date.now();

export type Client = ReturnType<typeof clientAs>;

type CampaignInput = Parameters<Client['couponCampaigns']['create']>[0];

/** A running percent campaign; `fields` change it. */
export const campaign = (fields: Partial<CampaignInput> = {}): CampaignInput => ({
  title: 'Spring',
  kind: 'percent',
  value: 10,
  startDate: new Date(now - day),
  endDate: new Date(now + 30 * day),
  ...fields,
});

/** A campaign whose one static code allows `usageLimit` uses, `perUser` per customer. */
export const staticCoupon = async (
  client: Client,
  code: string,
  {
    usageLimit = 1,
    perUser = null as number | null,
    ...fields
  }: Partial<CampaignInput> & {
    usageLimit?: number;
    perUser?: number | null;
  } = {},
) => {
  const created = await client.couponCampaigns.create(
    campaign({
      codeRule: { staticCode: code, usageLimit, redemptionLimitPerUser: perUser },
      ...fields,
    }),
  );

  await client.coupons.generate({ campaignId: created.id });

  return created;
};

export const couponOf = async (client: Client, code: string) => {
  const { items } = await client.coupons.list({ search: code });

  return items.find((item) => item.code === code);
};

export const dealWith = async (client: Client, orgId: string, customerName = 'Bat') => {
  const { stages } = await pipelineWith(client, ['New', 'Won']);
  const [open = '', won = ''] = stages.map((stage) => stage.id);
  const tea = await addProduct(orgId, { name: 'Tea', price: 10_000 });
  const customer = addCustomer(orgId, { firstName: customerName });

  const deal = await client.deals.create({
    stageId: open,
    name: 'Order',
    customerId: customer.id,
    lines: [{ productId: tea.id, quantity: 2 }],
  });

  return { deal, open, won, tea, customer };
};
