import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { pool } from '#/db/client.ts';
import { mapInSequence } from '#/modules/shared.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProgram, editProgram, givePoints, loyalty } from '#/test/fake-loyalty.ts';
import { deliverQueued } from '#/test/jobs.ts';
import { customerIn, movesOf, ownerOf, pointsOf } from '../../__tests__/helpers.ts';
import { type Client, campaignIn, dealIn } from './helpers.ts';

// Paying for a deal with points: sales checks the payment type's rules and core takes the points
// before the save commits, so a refusal stops the save, and a save that fails after taking them
// gives them back. What a deal pays less goes back in its job. A deal of 20_000 on a programme of
// ₮1 (100) a point.

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

const pointsJobs = (orgId: string) => deliverQueued(app, orgId, 'loyalty.points');

/** A deal of 20_000 whose pipeline pays with the campaign's programme; the customer holds 150. */
const setUp = async (org: string, rules: { minBalance?: number; maxShare?: number } = {}) => {
  const client = clientAs(org);
  const { program, campaign } = await campaignIn(client, org);
  const set = await dealIn(client, org, campaign, rules);

  await givePoints(org, ownerOf(set.customer), program.id, 150);

  return { client, program, ...set };
};

/** The deal's payments: `points` money with points, the rest in cash. */
const paying = (client: Client, deal: { id: string }, type: string, points: number) =>
  client.deals.update({ id: deal.id, payments: { [type]: points, cash: 20_000 - points } });

describe('paying for a deal with points', () => {
  it('takes the points in core before the deal saves, and refuses more than the balance', async () => {
    const org = 'org-ds1';
    const { client, program, deal, customer, points } = await setUp(org);

    const saved = await paying(client, deal, points, 10_000);

    expect(saved.payments).toEqual({ [points]: 10_000, cash: 10_000 });
    // Taken as the save committed, before any job ran.
    expect(pointsOf(org, customer, program.id)).toBe(50);

    await expect(paying(client, deal, points, 20_000)).rejects.toThrow(
      'Not enough points: 50 available',
    );

    // The refused save left the deal and its points as they were.
    expect((await client.deals.get({ id: deal.id })).payments[points]).toBe(10_000);
    expect(pointsOf(org, customer, program.id)).toBe(50);
    expect(movesOf(org, customer)).toEqual([
      ['adjust', 150],
      ['spend', -100],
    ]);
  });

  it('refuses a payment its payment type’s rules don’t allow', async () => {
    const org = 'org-ds2';

    const { client, program, deal, customer, points } = await setUp(org, {
      minBalance: 200,
      maxShare: 50,
    });

    await expect(paying(client, deal, points, 12_000)).rejects.toThrow(
      'Points pays at most 50% of a sale',
    );

    await expect(paying(client, deal, points, 5_000)).rejects.toThrow(
      'Points pays once the balance reaches 200 points',
    );

    expect(pointsOf(org, customer, program.id)).toBe(150);
  });

  it('gives back a lowered payment at the price it paid, and prices a raise at today’s', async () => {
    const org = 'org-ds3';
    const { client, program, deal, customer, points } = await setUp(org);

    await paying(client, deal, points, 10_000);
    expect(pointsOf(org, customer, program.id)).toBe(50);

    // A point now pays ₮2: the 100 points paid ₮100 stay at the price they paid.
    await editProgram(org, program.id, { pointValue: 200 });

    await paying(client, deal, points, 5_000);
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(100);

    // ₮40 more at ₮2 a point: 20 points.
    await paying(client, deal, points, 9_000);
    expect(pointsOf(org, customer, program.id)).toBe(80);
  });

  it('gives the points back in a refund stage, and takes them again when the deal leaves it', async () => {
    const org = 'org-ds4';
    const { client, program, deal, open, lost, customer, points } = await setUp(org);

    await paying(client, deal, points, 10_000);
    await client.deals.move({ id: deal.id, stageId: lost });
    await pointsJobs(org);
    expect(pointsOf(org, customer, program.id)).toBe(150);

    await client.deals.move({ id: deal.id, stageId: open });
    expect(pointsOf(org, customer, program.id)).toBe(50);
  });

  it('pays in the order the pipeline lists its programmes, giving back what a failed save took', async () => {
    const org = 'org-ds5';
    const { client, program, deal, customer, points, pipeline, stages } = await setUp(org);
    const other = await addProgram(org, { name: 'Gift points' });
    const pointsRow = { programId: program.id, title: 'Points' };
    const giftRow = { programId: other.id, title: 'Gift points' };

    const listing = (...rows: (typeof pointsRow)[]) =>
      client.pipelines.update({
        id: pipeline.id,
        name: pipeline.name,
        stages,
        paymentTypes: [{ type: 'cash', title: 'Cash' }, ...rows],
      });

    const saved = await listing(pointsRow, giftRow);
    const gift = saved.paymentTypes.find((type) => type.programId === other.id)?.type ?? '';

    // The customer holds no gift points.
    const save = () =>
      client.deals.update({
        id: deal.id,
        payments: { [points]: 5_000, [gift]: 5_000, cash: 10_000 },
      });

    await expect(save()).rejects.toThrow('Not enough points');

    // Core took Points' points before it refused Gift points'; they came back.
    expect(pointsOf(org, customer, program.id)).toBe(150);
    expect(movesOf(org, customer).map(([kind]) => kind)).toEqual(['adjust', 'spend', 'reverse']);
    expect((await client.deals.get({ id: deal.id })).payments).toEqual({});

    // Listed first, Gift points is refused before Points pays anything.
    await listing(giftRow, pointsRow);
    await expect(save()).rejects.toThrow('Not enough points');
    expect(movesOf(org, customer).map(([kind]) => kind)).toEqual(['adjust', 'spend', 'reverse']);
  });

  it('gives back what a removed deal paid with points', async () => {
    const org = 'org-ds6';
    const { client, program, deal, customer, points } = await setUp(org);

    await paying(client, deal, points, 10_000);
    await client.deals.remove({ id: deal.id });
    await pointsJobs(org);

    expect(pointsOf(org, customer, program.id)).toBe(150);
  });

  it('refuses a payment from a programme archived since the pipeline took it', async () => {
    const org = 'org-ds7';
    const { client, program, deal, customer, points } = await setUp(org);

    await loyalty.forOrg(org, { member: 'member-1' }).loyaltyPrograms.archive({ id: program.id });

    await expect(paying(client, deal, points, 5_000)).rejects.toThrow('is archived');
    expect(pointsOf(org, customer, program.id)).toBe(150);
  });

  it('pays with points only with a customer or company on the deal', async () => {
    const org = 'org-ds8';
    const client = clientAs(org);
    const program = await addProgram(org);
    const { pipeline, stages } = await pipelineWith(client, ['New']);

    const saved = await client.pipelines.update({
      id: pipeline.id,
      name: pipeline.name,
      stages: stages.map(({ id, name, probability }) => ({ id, name, probability })),
      paymentTypes: [{ programId: program.id, title: 'Points' }],
    });

    const points = saved.paymentTypes[0]?.type ?? '';

    await expect(
      client.deals.create({
        stageId: stages[0]?.id ?? '',
        name: 'Walk-in',
        payments: { [points]: 1 },
      }),
    ).rejects.toThrow('Attach a customer or company to pay with points');
  });

  it('pays with points on more deals at once than the database pool has connections', async () => {
    const org = 'org-ds9';
    const { client, program, open, tea, points } = await setUp(org);

    // pg fills in its default size, which its type leaves optional.
    const connections = pool.options.max ?? 10;

    // Each deal is its own customer's, who holds 150 points.
    const sales = await mapInSequence(
      Array.from({ length: connections + 1 }, (_, n) => n),
      async (n) => {
        const customer = customerIn(org);

        const deal = await client.deals.create({
          stageId: open,
          name: `Order ${String(n)}`,
          customerId: customer.id,
          lines: [{ productId: tea.id, quantity: 2 }],
        });

        await givePoints(org, ownerOf(customer), program.id, 150);

        return { customer, deal };
      },
    );

    const saved = await Promise.all(sales.map(({ deal }) => paying(client, deal, points, 10_000)));

    expect(saved.map((deal) => deal.payments[points])).toEqual(sales.map(() => 10_000));
    expect(sales.map(({ customer }) => pointsOf(org, customer, program.id))).toEqual(
      sales.map(() => 50),
    );
  });
});
