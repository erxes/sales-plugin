import { describe, expect, it } from 'vite-plus/test';
import { clientAs } from '#/test/client.ts';
import { addCompany, addProduct } from '#/test/fake-core.ts';
import { bonusFor, dealOf, linesOf, productsIn, voucherNow } from './dealHelpers.ts';
import { bonusCampaign, customerIn, voucherFor } from './helpers.ts';

describe('bonus vouchers on a deal', () => {
  it('gives the free units by itself, and follows the quantity', async () => {
    const org = 'org-vb1';
    const client = clientAs(org);
    const { coffee, cake } = await productsIn(org);
    const { customer, voucherId } = await bonusFor(client, org, coffee.id, 2);

    const { deal } = await dealOf(client, customer.id, [
      { productId: coffee.id, quantity: 1 },
      { productId: cake.id, quantity: 1 },
    ]);

    expect(await linesOf(client, deal.id)).toEqual({
      total: 5_000,
      lines: { Coffee: { voucher: 4_000, amount: 0 }, Cake: { voucher: 0, amount: 5_000 } },
    });
    expect((await client.vouchers.ofDeal({ dealId: deal.id })).bonus).toMatchObject([
      { id: voucherId, campaignTitle: 'Free coffee', units: 1, redeemed: false, state: 'new' },
    ]);

    const line = (await client.deals.get({ id: deal.id })).lines[0];

    const coffeeLine = (quantity: number) =>
      client.dealLines.update({ id: line?.id ?? '', line: { productId: coffee.id, quantity } });

    // Three cups: the voucher's two units are free, the third is paid.
    await coffeeLine(3);
    expect((await linesOf(client, deal.id)).lines.Coffee).toEqual({
      voucher: 8_000,
      amount: 4_000,
    });

    await coffeeLine(1);
    expect((await client.vouchers.ofDeal({ dealId: deal.id })).bonus).toMatchObject([{ units: 1 }]);

    // Without the product the voucher gives nothing, and keeps its units for another sale.
    await client.dealLines.remove({ dealId: deal.id, ids: [line?.id ?? ''] });

    expect((await client.vouchers.ofDeal({ dealId: deal.id })).bonus).toEqual([]);
    expect(await voucherNow(client, voucherId)).toMatchObject({
      status: 'new',
      bonusUsed: 0,
      uses: [],
      actions: ['issued', 'held', 'held', 'held', 'released'],
    });
  });

  it('shares the units among the customer’s deals, and spends the oldest voucher first', async () => {
    const org = 'org-vb2';
    const client = clientAs(org);
    const { coffee } = await productsIn(org);
    const { customer, voucherId: first } = await bonusFor(client, org, coffee.id, 2);
    const { voucherId: second } = await bonusFor(client, org, coffee.id, 2, customer);
    const threeCups = [{ productId: coffee.id, quantity: 3 }];

    // The units each voucher gives the deal, by voucher.
    const unitsOn = async (dealId: string) =>
      Object.fromEntries(
        (await client.vouchers.ofDeal({ dealId })).bonus.map(({ id, units }) => [id, units]),
      );

    const { deal, lost } = await dealOf(client, customer.id, threeCups);

    expect(await unitsOn(deal.id)).toEqual({ [first]: 2, [second]: 1 });

    // Another deal takes only what is left, and the rest once the first lets go of them.
    const other = await dealOf(client, customer.id, threeCups);

    expect(await unitsOn(other.deal.id)).toEqual({ [second]: 1 });
    expect((await linesOf(client, other.deal.id)).lines.Coffee).toEqual({
      voucher: 4_000,
      amount: 8_000,
    });

    await client.deals.move({ id: deal.id, stageId: lost });
    await client.dealLines.update({
      id: (await client.deals.get({ id: other.deal.id })).lines[0]?.id ?? '',
      line: { productId: coffee.id, quantity: 4 },
    });

    expect(await unitsOn(other.deal.id)).toEqual({ [first]: 2, [second]: 2 });
    expect((await linesOf(client, other.deal.id)).lines.Coffee).toEqual({
      voucher: 16_000,
      amount: 0,
    });
  });

  it('lets go of what the deal’s new customer doesn’t hold', async () => {
    const org = 'org-vb3';
    const client = clientAs(org);
    const { tea, coffee } = await productsIn(org);

    const { customer, voucher } = await voucherFor(client, org, {
      restrictions: { productIds: [tea.id] },
    });

    const { voucherId: bonus } = await bonusFor(client, org, coffee.id, 2, customer);

    const { deal } = await dealOf(client, customer.id, [
      { productId: tea.id, quantity: 1 },
      { productId: coffee.id, quantity: 1 },
    ]);

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id });
    expect((await linesOf(client, deal.id)).total).toBe(10_000 - 1_000);

    await client.deals.update({ id: deal.id, customerId: customerIn(org, 'Dorj').id });

    expect(await client.vouchers.ofDeal({ dealId: deal.id })).toMatchObject({
      picked: null,
      bonus: [],
    });
    expect(await linesOf(client, deal.id)).toMatchObject({ total: 14_000 });
    expect((await voucherNow(client, voucher.id)).status).toBe('new');
    expect((await voucherNow(client, bonus)).uses).toEqual([]);

    // Back to the first customer: the free units come back by themselves, the pick doesn't.
    await client.deals.update({ id: deal.id, customerId: customer.id });

    expect(await client.vouchers.ofDeal({ dealId: deal.id })).toMatchObject({
      picked: null,
      bonus: [{ id: bonus, units: 1 }],
      choices: [{ id: voucher.id, canPick: true }],
    });
  });

  it('gives a company’s units on its deals, and none of another product', async () => {
    const org = 'org-vb4';
    const client = clientAs(org);
    const { tea, coffee } = await productsIn(org);

    const campaign = await client.voucherCampaigns.create(
      bonusCampaign({ bonusProductId: tea.id, bonusCount: 5 }),
    );

    const company = addCompany(org, 'Nomin');

    const [teaVoucher = ''] = (
      await client.vouchers.issue({
        campaignId: campaign.id,
        ownerType: 'company',
        ownerIds: [company.id],
      })
    ).issued;

    const { voucherId: coffeeVoucher, customer } = await bonusFor(client, org, coffee.id);
    const { deal } = await dealOf(client, customer.id, [{ productId: tea.id, quantity: 2 }]);

    expect((await client.vouchers.ofDeal({ dealId: deal.id })).bonus).toEqual([]);

    await client.deals.update({ id: deal.id, companyId: company.id });

    expect(
      (await client.vouchers.ofDeal({ dealId: deal.id })).bonus.map(({ id, units }) => [id, units]),
    ).toEqual([[teaVoucher, 2]]);
    expect((await linesOf(client, deal.id)).total).toBe(0);
    expect((await voucherNow(client, coffeeVoucher)).uses).toEqual([]);
  });

  it('discounts only what a line has left after its free units, as the till does', async () => {
    const org = 'org-vb5';
    const client = clientAs(org);
    const latte = await addProduct(org, { name: 'Latte', price: 10_000 });
    const scone = await addProduct(org, { name: 'Scone', price: 10_000 });
    const { customer, voucher } = await voucherFor(client, org);
    const { voucherId: bonus } = await bonusFor(client, org, latte.id, 1, customer);

    const { deal } = await dealOf(client, customer.id, [{ productId: latte.id, quantity: 3 }]);

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id });

    // One latte free, then 10% of the two paid: 10,000 + 2,000 off, not 10% of all three.
    expect((await linesOf(client, deal.id)).lines.Latte).toEqual({
      voucher: 12_000,
      amount: 18_000,
    });

    // An amount spreads by what each covered line has left to pay: 20,000 and 10,000.
    const fixed = await voucherFor(client, org, { kind: 'amount', value: 3_000 });

    await bonusFor(client, org, latte.id, 1, fixed.customer);

    const other = await dealOf(client, fixed.customer.id, [
      { productId: latte.id, quantity: 3 },
      { productId: scone.id, quantity: 1 },
    ]);

    await client.vouchers.setOnDeal({ dealId: other.deal.id, voucherId: fixed.voucher.id });

    expect((await linesOf(client, other.deal.id)).lines).toEqual({
      Latte: { voucher: 10_000 + 2_000, amount: 18_000 },
      Scone: { voucher: 1_000, amount: 9_000 },
    });
    expect((await voucherNow(client, bonus)).uses).toMatchObject([{ quantity: 1 }]);
  });
});
