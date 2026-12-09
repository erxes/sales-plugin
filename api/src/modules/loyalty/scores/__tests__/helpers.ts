import type { LoyaltyProgramSeed } from '@erxes/plugin-sdk/testing';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { addProgram, givePoints } from '#/test/fake-loyalty.ts';
import { customerIn, ownerOf } from '../../__tests__/helpers.ts';

// What the score tests share: earning rows, a campaign on a core programme that lists sales, and a
// deal whose pipeline, or a POS whose till, pays with its points.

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
  fields: { amountSource?: 'paid' | 'total'; rounding?: 'floor' | 'round' } = {},
) => ({ amountSource: 'paid' as const, rounding: 'floor' as const, ...fields, rows });

/**
 * A programme in core of ₮1 a point (`programFields` change it) and an active campaign earning
 * `percent`% of the paid amount into it.
 */
export const campaignIn = async (
  client: Client,
  orgId: string,
  percent = 10,
  fields: Partial<Parameters<Client['scoreCampaigns']['create']>[0]> = {},
  programFields: Partial<LoyaltyProgramSeed> = {},
) => {
  const program = await addProgram(orgId, programFields);

  const campaign = await client.scoreCampaigns.create({
    title: `Points ${String(Math.random())}`,
    programId: program.id,
    earnTable: tableOf([earnRow('base', 'percent', { all: percent })]),
    ...fields,
  });

  return { program, campaign };
};

/**
 * A pipeline that takes the campaign's programme as a payment (`points`, its key) under `rules`,
 * deals earning the campaign in the Won stage and giving it back in Lost; and a customer's deal of
 * two teas (20_000) in New.
 */
export const dealIn = async (
  client: Client,
  orgId: string,
  campaign: Awaited<ReturnType<Client['scoreCampaigns']['create']>>,
  /** The points payment type's rules. */
  rules: { minBalance?: number; maxShare?: number } = {},
) => {
  const { pipeline, board, stages } = await pipelineWith(client, ['New', 'Won', 'Lost']);
  const [open = '', won = '', lost = ''] = stages.map((stage) => stage.id);

  const saved = await client.pipelines.update({
    id: pipeline.id,
    name: pipeline.name,
    stages: stages.map(({ id, name, probability }) => ({ id, name, probability })),
    paymentTypes: [
      { type: 'cash', title: 'Cash' },
      { programId: campaign.programId, title: 'Points', ...rules },
    ],
  });

  const points = saved.paymentTypes.find((type) => type.programId)?.type ?? '';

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

  const pipelineStages = stages.map(({ id, name, probability }) => ({ id, name, probability }));

  return { deal, open, won, lost, customer, tea, pipeline, board, points, stages: pipelineStages };
};

/**
 * A POS earning 10% of what is paid with money, whose till takes the programme's points
 * (`points`, its payment type) for half a sale; a customer holding 50, and tea at 5_000.
 */
export const tillIn = async (orgId: string) => {
  const client = clientAs(orgId);

  const { program, campaign } = await campaignIn(client, orgId, 10);
  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });
  const customer = customerIn(orgId);

  const settings = {
    name: 'Till',
    paymentTypes: [
      { type: 'card', title: 'Card' },
      { programId: program.id, maxShare: 50 },
    ],
    earnCampaignId: campaign.id,
  };

  const { id, token, paymentTypes } = await client.pos.create(settings);

  /** The POS's paid orders earn under another campaign from now on. */
  const earnUnder = (earnCampaignId: string) =>
    client.pos.update({ id, ...settings, earnCampaignId });

  // The programme's payment type, keyed by the programme.
  const points = paymentTypes.find((row) => row.programId)?.type ?? '';

  await givePoints(orgId, ownerOf(customer), program.id, 50);

  return { client, program, campaign, customer, tea, token, points, earnUnder };
};
