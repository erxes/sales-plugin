import { describe, expect, it } from 'vite-plus/test';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { clientAs, eventsOf } from '#/test/client.ts';
import { bonusFor, dealOf, linesOf, productsIn, voucherNow } from './dealHelpers.ts';
import { type Client, voucherFor } from './helpers.ts';

/**
 * A deal of a tea and a coffee for a customer holding a 10% voucher, picked on it, and a voucher
 * giving one coffee free: 10,000 + 4,000 less 1,000 and 4,000.
 */
const dealWithVouchers = async (client: Client, orgId: string) => {
  const { tea, coffee, cake } = await productsIn(orgId);

  const { customer, voucher } = await voucherFor(client, orgId, {
    restrictions: { productIds: [tea.id] },
  });

  const { voucherId: bonus } = await bonusFor(client, orgId, coffee.id, 1, customer);

  const stages = await dealOf(client, customer.id, [
    { productId: tea.id, quantity: 1 },
    { productId: coffee.id, quantity: 1 },
  ]);

  await client.vouchers.setOnDeal({ dealId: stages.deal.id, voucherId: voucher.id });

  return { ...stages, voucherId: voucher.id, bonus, cake, customer };
};

describe('a deal’s vouchers as it ends', () => {
  it('uses them when won, once, and keeps them as the lines change', async () => {
    const org = 'org-vs1';
    const client = clientAs(org);
    const { deal, won, paid, voucherId, bonus, cake } = await dealWithVouchers(client, org);

    expect((await linesOf(client, deal.id)).total).toBe(9_000);

    await client.deals.move({ id: deal.id, stageId: won });

    expect(await client.vouchers.ofDeal({ dealId: deal.id })).toMatchObject({
      picked: { id: voucherId, redeemed: true, state: 'used' },
      bonus: [{ id: bonus, units: 1, redeemed: true, state: 'used' }],
    });
    expect(await voucherNow(client, voucherId)).toMatchObject({
      status: 'used',
      actions: ['issued', 'held', 'used'],
    });
    expect(await voucherNow(client, bonus)).toMatchObject({ status: 'used', bonusUsed: 1 });

    // Won again, or changed once won, it uses nothing more and keeps what it took off.
    await client.deals.move({ id: deal.id, stageId: paid });
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: cake.id, quantity: 1 }] });

    expect(await linesOf(client, deal.id)).toMatchObject({
      total: 9_000 + 5_000,
      lines: { Tea: { voucher: 1_000 }, Coffee: { voucher: 4_000 }, Cake: { voucher: 0 } },
    });
    expect((await voucherNow(client, voucherId)).actions).toEqual(['issued', 'held', 'used']);
    expect((await voucherNow(client, bonus)).bonusUsed).toBe(1);
    expect(
      (await eventsOf(org)).filter(
        (event) => event.type === LOYALTY_EVENTS.voucherUsed && event.entityId === deal.id,
      ),
    ).toHaveLength(2);

    // Used, the voucher stays on the deal.
    await expect(client.vouchers.setOnDeal({ dealId: deal.id, voucherId: null })).rejects.toThrow(
      'The deal used voucher Birthday when it was won, so it stays',
    );
  });

  it('gives back what a won deal used when it leaves won', async () => {
    const org = 'org-vs2';
    const client = clientAs(org);
    const { deal, open, won, voucherId, bonus } = await dealWithVouchers(client, org);

    await client.deals.move({ id: deal.id, stageId: won });
    await client.deals.move({ id: deal.id, stageId: open });

    expect(await voucherNow(client, voucherId)).toMatchObject({
      status: 'new',
      usedAt: null,
      uses: [],
      actions: ['issued', 'held', 'used', 'returned'],
    });

    // Open again, the free coffee comes back by itself; the discount is picked again by hand.
    expect(await client.vouchers.ofDeal({ dealId: deal.id })).toMatchObject({
      picked: null,
      bonus: [{ id: bonus, units: 1, redeemed: false }],
      choices: [{ id: voucherId, canPick: true }],
    });
    expect(await voucherNow(client, bonus)).toMatchObject({ status: 'new', bonusUsed: 0 });
    expect((await linesOf(client, deal.id)).total).toBe(10_000);

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId });
    await client.deals.move({ id: deal.id, stageId: won });

    expect((await voucherNow(client, voucherId)).status).toBe('used');
    expect((await linesOf(client, deal.id)).total).toBe(9_000);
  });

  it('lets go of them when an open deal is lost, and takes the free units back reopened', async () => {
    const org = 'org-vs3';
    const client = clientAs(org);
    const { deal, open, lost, voucherId, bonus } = await dealWithVouchers(client, org);

    await client.deals.move({ id: deal.id, stageId: lost });

    expect(await client.vouchers.ofDeal({ dealId: deal.id })).toMatchObject({
      picked: null,
      bonus: [],
      choices: [
        {
          id: voucherId,
          canPick: false,
          reason: 'The deal is lost: move it back to an open stage first',
        },
      ],
    });
    expect(await linesOf(client, deal.id)).toMatchObject({ total: 14_000 });
    expect((await voucherNow(client, voucherId)).actions).toEqual(['issued', 'held', 'released']);
    await expect(client.vouchers.setOnDeal({ dealId: deal.id, voucherId })).rejects.toThrow(
      'The deal is lost',
    );

    await client.deals.move({ id: deal.id, stageId: open });

    expect((await client.vouchers.ofDeal({ dealId: deal.id })).bonus).toMatchObject([
      { id: bonus, units: 1 },
    ]);
    expect((await linesOf(client, deal.id)).total).toBe(10_000);
  });

  it('lets go of them when an open deal is archived, and not of a won one’s', async () => {
    const org = 'org-vs4';
    const client = clientAs(org);
    const first = await dealWithVouchers(client, org);
    const second = await dealWithVouchers(client, org);
    const third = await dealWithVouchers(client, org);

    await client.deals.archive({ id: first.deal.id });

    expect(await voucherNow(client, first.voucherId)).toMatchObject({ status: 'new', uses: [] });
    expect((await voucherNow(client, first.bonus)).uses).toEqual([]);
    expect((await linesOf(client, first.deal.id)).total).toBe(14_000);

    // Restored, the free units come back by themselves.
    await client.deals.restore({ id: first.deal.id });

    expect((await client.vouchers.ofDeal({ dealId: first.deal.id })).bonus).toMatchObject([
      { units: 1 },
    ]);

    await client.deals.archiveStage({ stageId: second.open });

    expect((await voucherNow(client, second.voucherId)).status).toBe('new');

    // A won deal archived keeps what it used.
    await client.deals.move({ id: third.deal.id, stageId: third.won });
    await client.deals.archiveStage({ stageId: third.won });

    expect((await voucherNow(client, third.voucherId)).status).toBe('used');
    expect((await linesOf(client, third.deal.id)).total).toBe(9_000);
  });

  it('gives back and lets go of them when the deal is removed', async () => {
    const org = 'org-vs5';
    const client = clientAs(org);
    const open = await dealWithVouchers(client, org);
    const won = await dealWithVouchers(client, org);

    await client.deals.move({ id: won.deal.id, stageId: won.won });
    await client.deals.remove({ id: open.deal.id });
    await client.deals.remove({ id: won.deal.id });

    expect(await voucherNow(client, open.voucherId)).toMatchObject({
      status: 'new',
      actions: ['issued', 'held', 'released'],
    });
    expect(await voucherNow(client, won.voucherId)).toMatchObject({
      status: 'new',
      actions: ['issued', 'held', 'used', 'returned'],
    });
    expect(await voucherNow(client, won.bonus)).toMatchObject({ bonusUsed: 0, uses: [] });
  });

  it('starts a copy with none of them and none of their discount', async () => {
    const org = 'org-vs6';
    const client = clientAs(org);
    const { deal, voucherId } = await dealWithVouchers(client, org);

    const copy = await client.deals.copy({ id: deal.id });

    expect(await client.vouchers.ofDeal({ dealId: copy.id })).toMatchObject({
      picked: null,
      bonus: [],
    });
    expect(await linesOf(client, copy.id)).toEqual({
      total: 14_000,
      lines: { Tea: { voucher: 0, amount: 10_000 }, Coffee: { voucher: 0, amount: 4_000 } },
    });
    expect((await voucherNow(client, voucherId)).uses).toMatchObject([{ targetId: deal.id }]);
  });

  it('gives a copy its customer’s free units once it is saved', async () => {
    const org = 'org-vs7';
    const client = clientAs(org);
    const { coffee } = await productsIn(org);
    const { customer, voucherId } = await bonusFor(client, org, coffee.id, 3);
    const { deal } = await dealOf(client, customer.id, [{ productId: coffee.id, quantity: 2 }]);

    const copy = await client.deals.copy({ id: deal.id });

    // The original holds two of the voucher's three units; the copy takes the one left.
    expect((await client.vouchers.ofDeal({ dealId: copy.id })).bonus).toMatchObject([
      { id: voucherId, units: 1 },
    ]);
    expect((await linesOf(client, copy.id)).lines.Coffee).toEqual({
      voucher: 4_000,
      amount: 4_000,
    });
  });
});
