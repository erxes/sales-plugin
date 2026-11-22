import { afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { permission } from '#/core.ts';
import { clientAs } from '#/test/client.ts';
import { addCategory, addProduct } from '#/test/fake-core.ts';
import { dealOf, linesOf, productsIn, voucherNow } from './dealHelpers.ts';
import {
  atTime,
  bonusCampaign,
  customerIn,
  day,
  discountCampaign,
  issueTo,
  now,
  voucherFor,
} from './helpers.ts';

afterEach(() => {
  vi.useRealTimers();
});

describe('a discount voucher on a deal', () => {
  it('takes its discount off the lines it covers, and follows them as they change', async () => {
    const org = 'org-vd1';
    const client = clientAs(org);
    const { tea, cake } = await productsIn(org);

    const { customer, voucher } = await voucherFor(client, org, {
      restrictions: { productIds: [tea.id] },
    });

    const { deal } = await dealOf(client, customer.id, [
      { productId: tea.id, quantity: 2 },
      { productId: cake.id, quantity: 1 },
    ]);

    const answer = await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id });

    expect(answer.picked).toMatchObject({
      id: voucher.id,
      campaignTitle: 'Birthday',
      kind: 'percent',
      value: 10,
      state: 'held',
      redeemed: false,
    });
    expect(await client.vouchers.ofDeal({ dealId: deal.id })).toEqual(answer);
    expect(await linesOf(client, deal.id)).toEqual({
      total: 23_000,
      lines: { Tea: { voucher: 2_000, amount: 18_000 }, Cake: { voucher: 0, amount: 5_000 } },
    });

    // The member's own 5% stays theirs, beside the voucher's 10%, as the quantity changes.
    const { lines } = await client.deals.get({ id: deal.id });
    const teaLine = lines.find((line) => line.name === 'Tea');

    await client.dealLines.update({
      id: teaLine?.id ?? '',
      line: { productId: tea.id, quantity: 3, discountPercent: 5 },
    });

    expect((await client.deals.get({ id: deal.id })).lines[0]).toMatchObject({
      manualDiscount: 1_500,
      voucherDiscount: 3_000,
      discount: 4_500,
      amount: 25_500,
    });
    expect(await voucherNow(client, voucher.id)).toMatchObject({
      status: 'held',
      uses: [{ targetType: 'deal', targetId: deal.id, redeemedAt: null }],
      actions: ['issued', 'held'],
    });

    // Taken off: the voucher is free again and the lines lose its discount.
    expect(
      (await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: null })).picked,
    ).toBeNull();
    expect((await linesOf(client, deal.id)).total).toBe(30_000 - 1_500 + 5_000);
    expect(await voucherNow(client, voucher.id)).toMatchObject({
      status: 'new',
      uses: [],
      actions: ['issued', 'held', 'released'],
    });
  });

  it('spreads an amount over the lines its categories cover, by their price', async () => {
    const org = 'org-vd2';
    const client = clientAs(org);
    const drinks = await addCategory(org, 'Drinks');
    const juices = await addCategory(org, 'Juices', drinks.id);
    const tea = await addProduct(org, { name: 'Tea', price: 10_000, categoryId: drinks.id });
    const juice = await addProduct(org, { name: 'Juice', price: 5_000, categoryId: juices.id });
    const cake = await addProduct(org, { name: 'Cake', price: 5_000 });

    const { customer, voucher } = await voucherFor(client, org, {
      kind: 'amount',
      value: 3_000,
      restrictions: { categoryIds: [drinks.id] },
    });

    const { deal } = await dealOf(client, customer.id, [
      { productId: tea.id, quantity: 2 },
      { productId: juice.id, quantity: 2 },
      { productId: cake.id, quantity: 1 },
    ]);

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id });

    expect(await linesOf(client, deal.id)).toEqual({
      total: 35_000 - 3_000,
      lines: {
        Tea: { voucher: 2_000, amount: 18_000 },
        Juice: { voucher: 1_000, amount: 9_000 },
        Cake: { voucher: 0, amount: 5_000 },
      },
    });

    // A product added later is covered too: the amount spreads over it as well.
    await client.dealLines.add({ dealId: deal.id, lines: [{ productId: juice.id, quantity: 2 }] });

    const { lines } = await client.deals.get({ id: deal.id });

    expect(lines.map((line) => line.voucherDiscount)).toEqual([1_500, 750, 0, 750]);
  });

  it('holds one discount voucher at a time and offers the others', async () => {
    const org = 'org-vd3';
    const client = clientAs(org);
    const { tea } = await productsIn(org);
    const { customer, voucher: first } = await voucherFor(client, org);

    const twenty = await client.voucherCampaigns.create(
      discountCampaign({ title: 'Twenty', value: 20 }),
    );

    const [second = ''] = (await issueTo(client, twenty.id, [customer.id])).issued;
    const { deal } = await dealOf(client, customer.id, [{ productId: tea.id, quantity: 1 }]);

    const offered = await client.vouchers.ofDeal({ dealId: deal.id });

    expect(offered.picked).toBeNull();
    expect(offered.choices.map(({ id, canPick, reason }) => ({ id, canPick, reason }))).toEqual(
      expect.arrayContaining([
        { id: first.id, canPick: true, reason: null },
        { id: second, canPick: true, reason: null },
      ]),
    );

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: first.id });

    const switched = await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: second });

    expect(switched.picked).toMatchObject({ id: second, campaignTitle: 'Twenty' });
    expect(switched.choices).toMatchObject([{ id: first.id, canPick: true, state: 'new' }]);
    expect((await linesOf(client, deal.id)).total).toBe(8_000);
    expect((await voucherNow(client, first.id)).actions).toEqual(['issued', 'held', 'released']);
  });

  it('refuses a voucher the deal can’t take, and says why beside each choice', async () => {
    const org = 'org-vd4';
    const client = clientAs(org);
    const { tea } = await productsIn(org);

    const { customer, voucher: big } = await voucherFor(client, org, {
      title: 'Big spender',
      restrictions: { minimumSpend: 50_000 },
    });

    const { voucher: theirs } = await voucherFor(client, org);
    const { deal } = await dealOf(client, customer.id, [{ productId: tea.id, quantity: 2 }]);
    const pick = (voucherId: string) => client.vouchers.setOnDeal({ dealId: deal.id, voucherId });

    const old = await atTime(new Date(now - 10 * day), async () => {
      const campaign = await client.voucherCampaigns.create(
        discountCampaign({ title: 'Old', validityCount: 2, validityUnit: 'day' }),
      );

      return (await issueTo(client, campaign.id, [customer.id])).issued[0] ?? '';
    });

    const free = await client.voucherCampaigns.create(bonusCampaign({ bonusProductId: tea.id }));
    const [bonus = ''] = (await issueTo(client, free.id, [customer.id])).issued;
    const cancelled = await client.voucherCampaigns.create(discountCampaign({ title: 'Gone' }));
    const [gone = ''] = (await issueTo(client, cancelled.id, [customer.id])).issued;

    await client.vouchers.cancel({ id: gone, reason: 'Given by mistake' });

    await expect(pick(theirs.id)).rejects.toThrow(
      'This voucher belongs to another customer: only their sales can use it',
    );
    await expect(pick(old)).rejects.toThrow('This voucher has expired');
    await expect(pick(bonus)).rejects.toThrow('A bonus voucher applies by itself');
    await expect(pick(gone)).rejects.toThrow('This voucher is cancelled');
    await expect(pick(big.id)).rejects.toThrow(
      'This voucher requires a minimum spend of MNT\u00a0500.00',
    );
    await expect(pick('no-such-voucher')).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // An empty deal spends nothing, so it doesn't meet a minimum either.
    const empty = await dealOf(client, customer.id, []);

    await expect(
      client.vouchers.setOnDeal({ dealId: empty.deal.id, voucherId: big.id }),
    ).rejects.toThrow('This voucher requires a minimum spend of MNT\u00a0500.00');

    // Nothing stuck: the deal holds none, and its customer's open ones are offered with why.
    const offered = await client.vouchers.ofDeal({ dealId: deal.id });

    expect(offered.picked).toBeNull();
    expect(offered.choices).toMatchObject([
      {
        id: big.id,
        canPick: false,
        reason: 'This voucher requires a minimum spend of MNT\u00a0500.00',
      },
    ]);
    expect((await linesOf(client, deal.id)).total).toBe(20_000);
  });

  it('never lets two deals hold one voucher', async () => {
    const org = 'org-vd5';
    const client = clientAs(org);
    const { tea } = await productsIn(org);
    const { customer, voucher } = await voucherFor(client, org);
    const lines = [{ productId: tea.id, quantity: 1 }];

    const deals = await Promise.all(
      Array.from({ length: 4 }, async () => (await dealOf(client, customer.id, lines)).deal),
    );

    // Reads side by side first, so each pick finds a connection open and they truly overlap.
    await Promise.all(deals.map((deal) => client.vouchers.ofDeal({ dealId: deal.id })));

    const results = await Promise.allSettled(
      deals.map((deal) => client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id })),
    );

    expect(results.filter((result) => result.status === 'fulfilled')).toHaveLength(1);

    const { uses, actions } = await voucherNow(client, voucher.id);
    const holder = deals.find((deal) => deal.id === uses[0]?.targetId);
    const other = deals.find((deal) => deal !== holder);

    expect(uses).toHaveLength(1);
    expect(actions).toEqual(['issued', 'held']);

    // Another deal is refused it, and sees why among its choices.
    await expect(
      client.vouchers.setOnDeal({ dealId: other?.id ?? '', voucherId: voucher.id }),
    ).rejects.toThrow('This voucher is held by another sale');
    expect((await client.vouchers.ofDeal({ dealId: other?.id ?? '' })).choices).toMatchObject([
      { id: voucher.id, canPick: false, reason: 'This voucher is held by another sale' },
    ]);
  });

  it('shows another organisation nothing, and needs deal.manage to pick', async () => {
    const org = 'org-vd6';
    const client = clientAs(org);
    const { tea } = await productsIn(org);
    const { customer, voucher } = await voucherFor(client, org);
    const { deal } = await dealOf(client, customer.id, [{ productId: tea.id, quantity: 1 }]);
    const viewer = clientAs(org, [permission('deal.view')]);

    await expect(
      viewer.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect((await viewer.vouchers.ofDeal({ dealId: deal.id })).choices).toHaveLength(1);
    await expect(clientAs(org, []).vouchers.ofDeal({ dealId: deal.id })).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });

    const other = clientAs('org-vd6-other');

    await expect(other.vouchers.ofDeal({ dealId: deal.id })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });
    await expect(
      other.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    // Nor can a deal of their own reach this organisation's voucher.
    const stranger = customerIn('org-vd6-other');
    const theirs = await dealOf(other, stranger.id, []);

    await expect(
      other.vouchers.setOnDeal({ dealId: theirs.deal.id, voucherId: voucher.id }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });
    expect((await voucherNow(client, voucher.id)).status).toBe('new');
  });

  it('refuses a voucher that takes nothing off the deal, and locks it among the choices', async () => {
    const org = 'org-vd7';
    const client = clientAs(org);
    const { tea, cake } = await productsIn(org);
    const nothing = 'This voucher takes nothing off this deal';

    const { customer, voucher } = await voucherFor(client, org, {
      title: 'Cake lover',
      restrictions: { productIds: [cake.id] },
    });

    // It covers only the cake, which the deal doesn't sell while its line is unticked.
    const { deal } = await dealOf(client, customer.id, [
      { productId: tea.id, quantity: 1 },
      { productId: cake.id, quantity: 1, used: false },
    ]);

    await expect(
      client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id }),
    ).rejects.toThrow(nothing);
    expect((await client.vouchers.ofDeal({ dealId: deal.id })).choices).toMatchObject([
      { id: voucher.id, canPick: false, reason: nothing },
    ]);
    expect(await voucherNow(client, voucher.id)).toMatchObject({ status: 'new', uses: [] });

    // Ticked, the cake takes it.
    const cakeLine = (await client.deals.get({ id: deal.id })).lines.find(
      (line) => line.name === 'Cake',
    );

    await client.dealLines.update({
      id: cakeLine?.id ?? '',
      line: { productId: cake.id, quantity: 1 },
    });

    expect((await client.vouchers.ofDeal({ dealId: deal.id })).choices).toMatchObject([
      { id: voucher.id, canPick: true, reason: null },
    ]);

    await client.vouchers.setOnDeal({ dealId: deal.id, voucherId: voucher.id });

    expect((await linesOf(client, deal.id)).lines.Cake).toEqual({ voucher: 500, amount: 4_500 });
  });
});
