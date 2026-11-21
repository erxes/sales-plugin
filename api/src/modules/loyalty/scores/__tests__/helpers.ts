import type { clientAs } from '#/test/client.ts';
import { pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { customerIn, walletIn } from '../../__tests__/helpers.ts';

// What the score tests share: earning rows, a campaign on a customer wallet, and a deal whose
// pipeline pays with its points.

export type Client = ReturnType<typeof clientAs>;

type Table = Parameters<Client['scoreCampaigns']['create']>[0]['earnTable'] & {};

type Row = NonNullable<NonNullable<Table>['rows']>[number];

export const earnRow = (
  kind: Row['kind'],
  valueType: Row['valueType'],
  values: Record<string, number>,
  {
    conditions,
    ...fields
  }: Partial<Omit<Row, 'conditions'>> & {
    conditions?: Partial<NonNullable<Row['conditions']>>;
  } = {},
): Row => ({
  name: `${kind} ${valueType}`,
  kind,
  valueType,
  values,
  conditions: {
    minAmount: null,
    maxAmount: null,
    firstPurchase: false,
    sources: [],
    products: null,
    ...conditions,
  },
  ...fields,
});

export const tableOf = (
  rows: Row[],
  fields: { amountSource?: 'paid' | 'total'; rounding?: 'floor' | 'round' | 'none' } = {},
) => ({ amountSource: 'paid' as const, rounding: 'none' as const, ...fields, rows });

/** A customer wallet of ₮1 a point and an active campaign earning `percent`% of the paid amount. */
export const campaignIn = async (
  client: Client,
  percent = 10,
  fields: Partial<Parameters<Client['scoreCampaigns']['create']>[0]> = {},
  walletFields: Parameters<typeof walletIn>[1] = {},
) => {
  const wallet = await walletIn(client, walletFields);

  const campaign = await client.scoreCampaigns.create({
    title: `Points ${Math.random()}`,
    walletId: wallet.id,
    earnTable: tableOf([earnRow('base', 'percent', { all: percent })]),
    ...fields,
  });

  return { wallet, campaign };
};

/**
 * A pipeline that takes the campaign's wallet as a payment (`points`, its key), deals earning
 * the campaign in the Won stage and giving it back in Lost; and a customer's deal of two teas
 * (20_000) in New.
 */
export const dealIn = async (
  client: Client,
  orgId: string,
  campaign: Awaited<ReturnType<Client['scoreCampaigns']['create']>>,
) => {
  const { pipeline, board, stages } = await pipelineWith(client, ['New', 'Won', 'Lost']);
  const [open = '', won = '', lost = ''] = stages.map((stage) => stage.id);

  const saved = await client.pipelines.update({
    id: pipeline.id,
    name: pipeline.name,
    stages: stages.map(({ id, name, probability }) => ({ id, name, probability })),
    paymentTypes: [
      { type: 'cash', title: 'Cash' },
      { walletId: campaign.walletId, title: 'Points' },
    ],
  });

  const points = saved.paymentTypes.find((type) => type.walletId)?.type ?? '';

  await client.scoreCampaigns.update({
    ...campaign,
    dealRules: [
      {
        reach: 'specific_stages',
        boardId: board.id,
        pipelineId: pipeline.id,
        earnStageIds: [won],
        refundStageIds: [lost],
      },
    ],
  });

  const tea = await addProduct(orgId, { name: 'Tea', price: 10_000 });
  const customer = customerIn(orgId);

  const deal = await client.deals.create({
    stageId: open,
    name: 'Order',
    customerId: customer.id,
    lines: [{ productId: tea.id, quantity: 2 }],
  });

  return { deal, open, won, lost, customer, tea, pipeline, board, points };
};

/** What the customer holds in the wallet. */
export const pointsOf = async (client: Client, customerId: string, walletId: string) => {
  const account = await client.loyaltyAccounts.ofOwner({
    ownerType: 'customer',
    ownerId: customerId,
  });

  return account?.balances.find((balance) => balance.walletId === walletId)?.balance ?? 0;
};
