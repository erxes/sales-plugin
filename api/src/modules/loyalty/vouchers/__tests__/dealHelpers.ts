import { addProduct } from '#/test/fake-core.ts';
import { bonusCampaign, type Client, customerIn, issueTo } from './helpers.ts';

// What the tests of vouchers on deals share: a pipeline that wins and loses, products to sell,
// and the deal's lines and totals as the deal reads them.

/**
 * A pipeline whose stages are open, won, won again, lost, and won ticking every line as a deal
 * enters it (`delivered`); their ids.
 */
const salesPipeline = async (client: Client) => {
  const board = await client.boards.create({ name: `Board ${Math.random()}` });

  const pipeline = await client.pipelines.create({
    boardId: board.id,
    name: 'Pipeline',
    stages: [
      { name: 'New', probability: '10' },
      { name: 'Won', probability: 'won' },
      { name: 'Paid', probability: 'won' },
      { name: 'Lost', probability: 'lost' },
      { name: 'Delivered', probability: 'won', defaultTick: true },
    ],
  });

  const { stages } = await client.pipelines.get({ id: pipeline.id });

  const [open = '', won = '', paid = '', lost = '', delivered = ''] = stages.map(
    (stage) => stage.id,
  );

  return { open, won, paid, lost, delivered };
};

/** Tea at 10,000, cake at 5,000 and coffee at 4,000. */
export const productsIn = async (orgId: string) => ({
  tea: await addProduct(orgId, { name: 'Tea', price: 10_000 }),
  cake: await addProduct(orgId, { name: 'Cake', price: 5_000 }),
  coffee: await addProduct(orgId, { name: 'Coffee', price: 4_000 }),
});

type LineInput = Parameters<Client['deals']['create']>[0]['lines'];

/** An open deal for the customer with `lines`, in a new pipeline. */
export const dealOf = async (client: Client, customerId: string, lines: LineInput) => {
  const stages = await salesPipeline(client);

  const deal = await client.deals.create({
    stageId: stages.open,
    name: 'Order',
    customerId,
    lines,
  });

  return { deal, ...stages };
};

/** What the deal's lines take off and come to, by product name, and its total. */
export const linesOf = async (client: Client, dealId: string) => {
  const deal = await client.deals.get({ id: dealId });

  return {
    total: deal.totalAmount,
    lines: Object.fromEntries(
      deal.lines.map((line) => [line.name, { voucher: line.voucherDiscount, amount: line.amount }]),
    ),
  };
};

/** A customer holding a bonus voucher worth `bonusCount` free units of the product. */
export const bonusFor = async (
  client: Client,
  orgId: string,
  productId: string,
  bonusCount = 2,
  customer = customerIn(orgId),
) => {
  const campaign = await client.voucherCampaigns.create(
    bonusCampaign({ bonusProductId: productId, bonusCount }),
  );

  const { issued } = await issueTo(client, campaign.id, [customer.id]);

  return { customer, voucherId: issued[0] ?? '' };
};

/** What the voucher reads as, with its uses and the actions of its history. */
export const voucherNow = async (client: Client, id: string) => {
  const voucher = await client.vouchers.get({ id });

  return { ...voucher, actions: voucher.history.map((row) => row.action) };
};
