import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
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
import { lineOf, orderOf, paidFor, tillOf } from './till.ts';

// What the till sees of the buyer's vouchers: which discount voucher the order can pick and why
// not, and what the picked one and the bonus ones take off the order's lines.

const app = await startApp();

afterAll(app.close);

afterEach(() => {
  vi.useRealTimers();
});

const reasons = (listed: { discounts: { campaignTitle: string; reason: string | null }[] }) =>
  Object.fromEntries(listed.discounts.map((row) => [row.campaignTitle, row.reason]));

describe('the buyer’s vouchers at the till', () => {
  it('lists which discount vouchers the order can pick and why not, and the free units left', async () => {
    const org = 'org-vpc1';
    const till = await tillOf(app, org);
    const { client, tea, coffee } = till;
    const { customer, campaign: birthday, voucher: tenOff } = await voucherFor(client, org);

    const campaigns = await Promise.all([
      client.voucherCampaigns.create(
        discountCampaign({ title: 'Big spender', restrictions: { minimumSpend: 50_000 } }),
      ),
      client.voucherCampaigns.create(
        discountCampaign({
          title: 'Coffee lover',
          kind: 'amount',
          value: 1_000,
          restrictions: { productIds: [coffee.id] },
        }),
      ),
      client.voucherCampaigns.create(bonusCampaign({ bonusProductId: coffee.id })),
    ]);

    await Promise.all(campaigns.map((campaign) => issueTo(client, campaign.id, [customer.id])));

    // Someone else's voucher, and one that worked for a day 40 days ago, are not listed.
    await issueTo(client, birthday.id, [customerIn(org, 'Dorj').id]);
    await atTime(new Date(now - 40 * day), async () => {
      const lastMonth = await client.voucherCampaigns.create(
        discountCampaign({ title: 'Last month', validityCount: 1, validityUnit: 'day' }),
      );

      await issueTo(client, lastMonth.id, [customer.id]);
    });

    const buyer = { buyerType: 'customer', buyerId: customer.id };
    const teaOnly = await till.vouchers({ ...buyer, lines: [lineOf(tea, 2)] });

    expect(reasons(teaOnly)).toEqual({
      Birthday: null,
      'Big spender': 'This voucher requires a minimum spend of MNT\u00a0500.00',
      'Coffee lover': 'This voucher takes nothing off this order',
    });
    expect(teaOnly.discounts.find((row) => row.id === tenOff.id)).toMatchObject({
      campaignTitle: 'Birthday',
      kind: 'percent',
      value: 10,
      state: 'new',
      pickable: true,
    });
    expect(teaOnly.bonuses).toMatchObject([
      { campaignTitle: 'Free coffee', bonusProductId: coffee.id, bonusCount: 2, left: 2 },
    ]);

    // Spending more, with coffee the free units leave a cup to pay for, every one fits.
    const bigOrder = [lineOf(tea, 10), lineOf(coffee, 3)];

    expect(reasons(await till.vouchers({ ...buyer, lines: bigOrder }))).toEqual({
      Birthday: null,
      'Big spender': null,
      'Coffee lover': null,
    });

    // Held by another order of the buyer, it can't be picked here; that order sees it as its own.
    await till.push(orderOf('b', customer.id, [lineOf(tea, 2, 1_000)], { voucherId: tenOff.id }));

    expect(reasons(await till.vouchers({ ...buyer, lines: bigOrder }))).toMatchObject({
      Birthday: 'This voucher is held by another sale',
    });
    expect(reasons(await till.vouchers({ ...buyer, orderId: 'b', lines: bigOrder }))).toMatchObject(
      {
        Birthday: null,
      },
    );

    // An order with no buyer has no vouchers.
    await expect(till.vouchers({ lines: bigOrder })).resolves.toEqual({
      discounts: [],
      bonuses: [],
    });
  });

  it('takes a percent or an amount off the products the voucher covers', async () => {
    const org = 'org-vpc2';
    const till = await tillOf(app, org);
    const { client, tea, coffee } = till;
    const { customer, voucher: tenOff } = await voucherFor(client, org);
    const buyer = { buyerType: 'customer', buyerId: customer.id };

    await expect(
      till.check({ ...buyer, voucherId: tenOff.id, lines: [lineOf(tea, 2), lineOf(coffee, 1)] }),
    ).resolves.toMatchObject({
      voucher: { id: tenOff.id, campaignTitle: 'Birthday', kind: 'percent', value: 10 },
      lines: [
        { productId: tea.id, freeUnits: 0, discountPercent: 10, discount: 1_000 },
        { productId: coffee.id, freeUnits: 0, discountPercent: 10, discount: 400 },
      ],
      bonuses: [],
    });

    // An amount off hot drinks spreads over their lines by price; coffee isn't one.
    const warmUp = await client.voucherCampaigns.create(
      discountCampaign({
        title: 'Warm up',
        kind: 'amount',
        value: 1_500,
        restrictions: { categoryIds: [till.hot.id] },
      }),
    );

    const [warm = ''] = (await issueTo(client, warmUp.id, [customer.id])).issued;

    const { lines } = await till.check({
      ...buyer,
      voucherId: warm,
      lines: [lineOf(tea, 2), lineOf(coffee, 1), lineOf(tea, 1)],
    });

    expect(lines).toEqual([
      { productId: tea.id, freeUnits: 0, discountPercent: 10, discount: 1_000 },
      { productId: coffee.id, freeUnits: 0, discountPercent: 0, discount: 0 },
      { productId: tea.id, freeUnits: 0, discountPercent: 10, discount: 500 },
    ]);
  });

  it('gives bonus vouchers’ free units by themselves, soonest to expire first, as many as are left', async () => {
    const org = 'org-vpc3';
    const till = await tillOf(app, org);
    const { client, tea, coffee } = till;
    const customer = customerIn(org);
    const buyer = { buyerType: 'customer', buyerId: customer.id };

    const freeCoffee = await client.voucherCampaigns.create(
      bonusCampaign({ bonusProductId: coffee.id }),
    );

    const [later = ''] = (await issueTo(client, freeCoffee.id, [customer.id])).issued;

    const [sooner = ''] = (
      await issueTo(client, freeCoffee.id, [customer.id], { endsAt: new Date(now + 5 * day) })
    ).issued;

    await expect(
      till.check({ ...buyer, lines: [lineOf(tea, 1), lineOf(coffee, 3)] }),
    ).resolves.toEqual({
      voucher: null,
      lines: [
        { productId: tea.id, freeUnits: 0, discountPercent: 0, discount: 0 },
        { productId: coffee.id, freeUnits: 3, discountPercent: 0, discount: 12_000 },
      ],
      bonuses: [
        { voucherId: sooner, campaignTitle: 'Free coffee', productId: coffee.id, quantity: 2 },
        { voucherId: later, campaignTitle: 'Free coffee', productId: coffee.id, quantity: 1 },
      ],
    });

    // Only whole units come free; a picked voucher takes its percent of what is left.
    const tenOff = await client.voucherCampaigns.create(discountCampaign());
    const [ten = ''] = (await issueTo(client, tenOff.id, [customer.id])).issued;

    await expect(
      till.check({ ...buyer, voucherId: ten, lines: [lineOf(coffee, 5), lineOf(coffee, 0.5)] }),
    ).resolves.toMatchObject({
      lines: [
        { productId: coffee.id, freeUnits: 4, discountPercent: 10, discount: 16_400 },
        { productId: coffee.id, freeUnits: 0, discountPercent: 10, discount: 200 },
      ],
    });

    // Units another order holds are not left for this one; the order holding them has them.
    await till.push(orderOf('a', customer.id, [lineOf(coffee, 3)]));

    await expect(till.check({ ...buyer, lines: [lineOf(coffee, 2)] })).resolves.toMatchObject({
      bonuses: [{ voucherId: later, quantity: 1 }],
    });
    await expect(
      till.check({ ...buyer, orderId: 'a', lines: [lineOf(coffee, 3)] }),
    ).resolves.toMatchObject({
      bonuses: [
        { voucherId: sooner, quantity: 2 },
        { voucherId: later, quantity: 1 },
      ],
    });

    // Another buyer gets none of them.
    await expect(
      till.check({
        buyerType: 'customer',
        buyerId: customerIn(org, 'Dorj').id,
        lines: [lineOf(coffee, 3)],
      }),
    ).resolves.toMatchObject({ bonuses: [], lines: [{ freeUnits: 0, discount: 0 }] });

    // A cup the order gets for nothing takes no free unit.
    await expect(
      till.check({ ...buyer, lines: [{ ...lineOf(coffee, 2), unitPrice: 0 }, lineOf(coffee, 1)] }),
    ).resolves.toMatchObject({
      lines: [
        { freeUnits: 0, discount: 0 },
        { freeUnits: 1, discount: 4_000 },
      ],
      bonuses: [{ voucherId: later, quantity: 1 }],
    });
  });

  it('refuses a voucher the order can’t use', async () => {
    const org = 'org-vpc4';
    const till = await tillOf(app, org);
    const { client, tea, coffee } = till;
    const { customer, campaign: birthday, voucher: tenOff } = await voucherFor(client, org);

    const issueOf = async (campaignId: string, ownerId = customer.id) =>
      (await issueTo(client, campaignId, [ownerId])).issued[0] ?? '';

    const [big, coffeeOnly, freeCoffee] = await Promise.all([
      client.voucherCampaigns.create(
        discountCampaign({ title: 'Big spender', restrictions: { minimumSpend: 20_000 } }),
      ),
      client.voucherCampaigns.create(
        discountCampaign({ title: 'Coffee lover', restrictions: { productIds: [coffee.id] } }),
      ),
      client.voucherCampaigns.create(bonusCampaign({ bonusProductId: coffee.id })),
    ]);

    const cancelled = await issueOf(birthday.id);

    await client.vouchers.cancel({ id: cancelled, reason: 'Given twice' });

    const expired = await atTime(new Date(now - 40 * day), async () => {
      const lastMonth = await client.voucherCampaigns.create(
        discountCampaign({ title: 'Last month', validityCount: 1, validityUnit: 'day' }),
      );

      return issueOf(lastMonth.id);
    });

    const buyer = { buyerType: 'customer', buyerId: customer.id };

    const refusal = async (voucherId: string, fields: Record<string, unknown> = {}) =>
      till.refused('/vouchers/check', { ...buyer, voucherId, lines: [lineOf(tea, 2)], ...fields });

    await expect(refusal(await issueOf(big.id))).resolves.toEqual({
      status: 400,
      message: 'This voucher requires a minimum spend of MNT\u00a0200.00',
    });
    await expect(refusal(await issueOf(coffeeOnly.id))).resolves.toEqual({
      status: 400,
      message: 'This voucher takes nothing off this order',
    });
    await expect(refusal(await issueOf(freeCoffee.id))).resolves.toEqual({
      status: 400,
      message: 'A bonus voucher applies by itself',
    });
    await expect(refusal(expired)).resolves.toEqual({
      status: 400,
      message: 'This voucher has expired',
    });
    await expect(refusal(cancelled)).resolves.toEqual({
      status: 400,
      message: 'This voucher is cancelled',
    });
    await expect(refusal(await issueOf(birthday.id, customerIn(org, 'Dorj').id))).resolves.toEqual({
      status: 400,
      message: 'This voucher belongs to another customer: only their sales can use it',
    });
    await expect(refusal(tenOff.id, { buyerType: null, buyerId: null })).resolves.toEqual({
      status: 400,
      message: 'This voucher belongs to one customer: add them to the sale to use it',
    });
    await expect(refusal('no-such-voucher')).resolves.toEqual({
      status: 404,
      message: 'No such voucher',
    });
  });

  it('honours the voucher an order picked while it worked, even once it has expired', async () => {
    const org = 'org-vpc5';
    const till = await tillOf(app, org);
    const { client, tea } = till;
    const lines = [lineOf(tea, 2, 1_000)];

    // Picked 40 days ago on a voucher that worked for a day.
    const { customer, voucher } = await atTime(new Date(now - 40 * day), async () => {
      const given = await voucherFor(client, org, { validityCount: 1, validityUnit: 'day' });

      await till.push(orderOf('a', given.customer.id, lines, { voucherId: given.voucher.id }));

      return given;
    });

    const buyer = { buyerType: 'customer', buyerId: customer.id };
    const ask = { ...buyer, voucherId: voucher.id, lines };

    await expect(till.refused('/vouchers/check', ask)).resolves.toEqual({
      status: 400,
      message: 'This voucher is held by another sale',
    });
    await expect(till.check({ ...ask, orderId: 'a' })).resolves.toMatchObject({
      voucher: { id: voucher.id, state: 'expired' },
      lines: [{ productId: tea.id, discountPercent: 10, discount: 1_000 }],
    });
    await expect(till.vouchers({ ...buyer, orderId: 'a', lines })).resolves.toMatchObject({
      discounts: [{ id: voucher.id, state: 'expired', pickable: true, reason: null }],
    });
    await expect(till.vouchers({ ...buyer, lines })).resolves.toEqual({
      discounts: [],
      bonuses: [],
    });

    const [paid] = await till.push(
      orderOf('a', customer.id, lines, { voucherId: voucher.id, ...paidFor(lines) }),
    );

    expect(paid?.error).toBeUndefined();
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'used',
    });
  });
});
