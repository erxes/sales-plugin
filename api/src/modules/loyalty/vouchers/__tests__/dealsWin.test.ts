import { eq } from 'drizzle-orm';
import { describe, expect, it } from 'vite-plus/test';
import { withOrg } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { clientAs } from '#/test/client.ts';
import { addCompany } from '#/test/fake-core.ts';
import { bonusFor, dealOf, linesOf, productsIn, voucherNow } from './dealHelpers.ts';
import { type Client, discountCampaign, voucherFor } from './helpers.ts';

const HELD_FOR_NOTHING =
  'This voucher takes nothing off the deal: take it off or add what it covers';

/** The deal's lines in order: name, whether ticked, and what the vouchers take off. */
const ticked = async (client: Client, dealId: string) =>
  (await client.deals.get({ id: dealId })).lines.map((line) => [
    line.name,
    line.used,
    line.voucherDiscount,
  ]);

/**
 * Core deleted the customer and nothing restated the deal: the link is gone, and the customer's
 * vouchers are still held on it.
 */
const customerGoneUnseen = (orgId: string, dealId: string) =>
  withOrg(orgId, (tx) => tx.update(deals).set({ customerId: null }).where(eq(deals.id, dealId)));

describe('a deal’s vouchers as it is won', () => {
  it('prices the lines a won stage ticks before it uses the vouchers', async () => {
    const org = 'org-vw1';
    const client = clientAs(org);
    const { tea, cake, coffee } = await productsIn(org);

    const { customer, voucher } = await voucherFor(client, org, {
      restrictions: { productIds: [tea.id, cake.id] },
    });

    const { voucherId: bonus } = await bonusFor(client, org, coffee.id, 2, customer);

    const { deal, delivered } = await dealOf(client, customer.id, [
      { productId: tea.id, quantity: 1 },
      { productId: cake.id, quantity: 1, used: false },
      { productId: coffee.id, quantity: 1 },
      { productId: coffee.id, quantity: 1, used: false },
    ]);

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id });

    expect(await ticked(client, deal.id)).toEqual([
      ['Tea', true, 1_000],
      ['Cake', false, 0],
      ['Coffee', true, 4_000],
      ['Coffee', false, 0],
    ]);

    // The stage ticks every line as the deal enters: the cake takes the discount, the second
    // coffee is free, and each voucher is used once.
    await client.deals.move({ id: deal.id, stageId: delivered });

    expect(await ticked(client, deal.id)).toEqual([
      ['Tea', true, 1_000],
      ['Cake', true, 500],
      ['Coffee', true, 4_000],
      ['Coffee', true, 4_000],
    ]);
    expect((await client.deals.get({ id: deal.id })).totalAmount).toBe(9_000 + 4_500);
    expect(await voucherNow(client, voucher.id)).toMatchObject({
      status: 'used',
      actions: ['issued', 'held', 'used'],
    });
    expect(await voucherNow(client, bonus)).toMatchObject({
      status: 'used',
      bonusUsed: 2,
      uses: [{ targetId: deal.id, quantity: 2 }],
    });
  });

  it('keeps a voucher that came to take nothing, and wins only once it takes something', async () => {
    const org = 'org-vw2';
    const client = clientAs(org);
    const { tea, cake } = await productsIn(org);

    const { customer, voucher } = await voucherFor(client, org, {
      restrictions: { productIds: [tea.id] },
    });

    const { deal, won, delivered } = await dealOf(client, customer.id, [
      { productId: tea.id, quantity: 1 },
      { productId: cake.id, quantity: 1 },
    ]);

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id });

    // Unticked, the tea takes nothing: the voucher stays on the deal, saying so.
    const teaLine = (await client.deals.get({ id: deal.id })).lines[0];

    await client.dealLines.update({
      id: teaLine?.id ?? '',
      line: { productId: tea.id, quantity: 1, used: false },
    });

    expect((await client.vouchers.ofDeal({ dealId: deal.id })).picked).toMatchObject({
      id: voucher.id,
      state: 'held',
      reason: HELD_FOR_NOTHING,
    });

    // It is never used for nothing: winning as it stands is refused, and nothing moves.
    await expect(client.deals.move({ id: deal.id, stageId: won })).rejects.toThrow(
      HELD_FOR_NOTHING,
    );
    expect((await voucherNow(client, voucher.id)).actions).toEqual(['issued', 'held']);

    // A stage that ticks every line prices the tea as the deal enters, so the voucher is used.
    await client.deals.move({ id: deal.id, stageId: delivered });

    expect((await voucherNow(client, voucher.id)).actions).toEqual(['issued', 'held', 'used']);
    expect((await linesOf(client, deal.id)).lines.Tea).toEqual({ voucher: 1_000, amount: 9_000 });
  });

  it('lets go of free units whose owner left the deal, and uses the rest', async () => {
    const org = 'org-vw3';
    const client = clientAs(org);
    const { tea, coffee } = await productsIn(org);
    const company = addCompany(org, 'Nomin');

    const campaign = await client.voucherCampaigns.create(
      discountCampaign({ restrictions: { productIds: [tea.id] } }),
    );

    const [theirs = ''] = (
      await client.vouchers.issue({
        campaignId: campaign.id,
        ownerType: 'company',
        ownerIds: [company.id],
      })
    ).issued;

    const { customer, voucherId: bonus } = await bonusFor(client, org, coffee.id, 2);

    const { deal, won } = await dealOf(client, customer.id, [
      { productId: tea.id, quantity: 1 },
      { productId: coffee.id, quantity: 1 },
    ]);

    await client.deals.update({ id: deal.id, companyId: company.id });
    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: theirs });
    await customerGoneUnseen(org, deal.id);

    // A free coffee can't be taken off by hand, so winning lets it go instead of refusing.
    await client.deals.move({ id: deal.id, stageId: won });

    expect(await voucherNow(client, bonus)).toMatchObject({
      status: 'new',
      bonusUsed: 0,
      uses: [],
    });
    expect((await voucherNow(client, theirs)).status).toBe('used');
    expect(await linesOf(client, deal.id)).toEqual({
      total: 9_000 + 4_000,
      lines: { Tea: { voucher: 1_000, amount: 9_000 }, Coffee: { voucher: 0, amount: 4_000 } },
    });
  });

  it('refuses winning with a picked voucher whose owner left, until it is taken off', async () => {
    const org = 'org-vw4';
    const client = clientAs(org);
    const { tea } = await productsIn(org);
    const { customer, voucher } = await voucherFor(client, org);
    const { deal, won } = await dealOf(client, customer.id, [{ productId: tea.id, quantity: 1 }]);

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id });
    await customerGoneUnseen(org, deal.id);

    await expect(client.deals.move({ id: deal.id, stageId: won })).rejects.toThrow(
      'This voucher belongs to one customer: add them to the sale to use it',
    );

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: null });
    await client.deals.move({ id: deal.id, stageId: won });

    expect(await voucherNow(client, voucher.id)).toMatchObject({
      status: 'new',
      actions: ['issued', 'held', 'released'],
    });
  });
});
