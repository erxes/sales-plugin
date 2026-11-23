import { afterAll, describe, expect, it } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { bonusCampaign, customerIn, issueTo, voucherFor } from './helpers.ts';
import { lineOf, orderOf, paidFor, returnedFor, tillOf } from './till.ts';

// The buyer's free units on a POS order, worked out from its lines; what a cancelled order lets
// go of; and two tills taking one voucher, or its last free units, at once.

const app = await startApp();

afterAll(app.close);

describe('free units, cancels and tills side by side', () => {
  it('works out the free units from the lines, and charges only those a paid order’s prices give', async () => {
    const org = 'org-vpp5';
    const till = await tillOf(app, org);
    const { client, coffee } = till;
    const customer = customerIn(org);

    const freeCoffee = await client.voucherCampaigns.create(
      bonusCampaign({ bonusProductId: coffee.id }),
    );

    const [bonus = ''] = (await issueTo(client, freeCoffee.id, [customer.id])).issued;
    const voucher = () => client.vouchers.get({ id: bonus });

    // Three cups, all three taken off: the voucher gives two, whatever the till took off.
    const [a] = await till.push(orderOf('a', customer.id, [lineOf(coffee, 3, 12_000)]));

    await expect(voucher()).resolves.toMatchObject({
      status: 'new',
      bonusUsed: 0,
      uses: [{ targetId: a?.id, quantity: 2, redeemedAt: null }],
    });

    // One cup fewer, one unit; another order of the buyer gets the one left.
    await till.push(orderOf('a', customer.id, [lineOf(coffee, 1)]));

    const [b] = await till.push(orderOf('b', customer.id, [lineOf(coffee, 2)]));

    expect((await voucher()).uses.map((use) => [use.targetId, use.quantity])).toEqual([
      [a?.id, 1],
      [b?.id, 1],
    ]);

    // Paid with its cup charged, the order uses none of the voucher: the unit stays on it.
    const charged = [lineOf(coffee, 1)];

    await expect(till.push(orderOf('a', customer.id, charged, paidFor(charged)))).resolves.toEqual([
      { clientId: 'a', id: a?.id },
    ]);
    await expect(voucher()).resolves.toMatchObject({
      bonusUsed: 0,
      uses: [{ targetId: b?.id, quantity: 1 }],
    });

    // A cup given free on a later line counts the same.
    const split = [lineOf(coffee, 1), lineOf(coffee, 1, 4_000)];
    const paid = orderOf('b', customer.id, split, paidFor(split));

    await till.push(paid);
    await expect(voucher()).resolves.toMatchObject({
      status: 'new',
      bonusUsed: 1,
      uses: [{ targetId: b?.id, quantity: 1 }],
    });

    // Its last unit goes on a third order; a return gives the unit back, and it works again.
    const last = [lineOf(coffee, 1, 4_000)];

    await till.push(orderOf('c', customer.id, last, paidFor(last)));
    await expect(voucher()).resolves.toMatchObject({ status: 'used', bonusUsed: 2 });
    await till.push({ ...paid, ...returnedFor(split) });
    await expect(voucher()).resolves.toMatchObject({
      status: 'new',
      bonusUsed: 1,
      uses: [{ quantity: 1 }],
    });
  });

  it('charges a bonus voucher given while an order was open only if the paid order gives its units', async () => {
    const org = 'org-vpp9';
    const till = await tillOf(app, org);
    const { client, coffee } = till;
    const customer = customerIn(org);
    const lines = [lineOf(coffee, 2)];
    const [a] = await till.push(orderOf('a', customer.id, lines));

    // Given once the order was taken, as an automation on a new order may.
    const freeCoffee = await client.voucherCampaigns.create(
      bonusCampaign({ bonusProductId: coffee.id }),
    );

    const [late = ''] = (await issueTo(client, freeCoffee.id, [customer.id])).issued;

    await expect(till.push(orderOf('a', customer.id, lines, paidFor(lines)))).resolves.toEqual([
      { clientId: 'a', id: a?.id },
    ]);
    await expect(client.vouchers.get({ id: late })).resolves.toMatchObject({
      status: 'new',
      bonusUsed: 0,
      uses: [],
    });
  });

  it('lets go of what an order cancelled before it was paid held, and refuses to cancel a paid one', async () => {
    const org = 'org-vpp7';
    const till = await tillOf(app, org);
    const { client, tea, coffee } = till;
    const { customer, voucher } = await voucherFor(client, org);

    const freeCoffee = await client.voucherCampaigns.create(
      bonusCampaign({ bonusProductId: coffee.id }),
    );

    const [bonus = ''] = (await issueTo(client, freeCoffee.id, [customer.id])).issued;
    const lines = [lineOf(tea, 2, 1_000), lineOf(coffee, 1, 4_000)];
    const [a] = await till.push(orderOf('a', customer.id, lines, { voucherId: voucher.id }));

    await expect(till.call('/orders/cancel', { id: 'a', userId: 'cashier-1' })).resolves.toEqual({
      status: 200,
      json: { clientId: 'a' },
    });
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'new',
      uses: [],
      history: [
        { action: 'issued' },
        { action: 'held' },
        { action: 'released', targetId: a?.id, createdBy: 'cashier-1' },
      ],
    });
    await expect(client.vouchers.get({ id: bonus })).resolves.toMatchObject({ uses: [] });
    await expect(client.posOrders.get({ id: a?.id ?? '' })).rejects.toMatchObject({
      code: 'NOT_FOUND',
    });

    // Cancelling it again, or an order never pushed, leaves nothing to do.
    await expect(till.call('/orders/cancel', { id: 'a' })).resolves.toEqual({
      status: 200,
      json: { clientId: 'a' },
    });

    const paid = [lineOf(tea, 2, 1_000)];

    await till.push(orderOf('b', customer.id, paid, { voucherId: voucher.id, ...paidFor(paid) }));
    await expect(till.refused('/orders/cancel', { id: 'b' })).resolves.toEqual({
      status: 409,
      message: 'Order N-b is paid: return it instead',
    });
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'used',
    });
  });

  it('gives a voucher, or its last free units, to one of two tills taking them at once', async () => {
    const org = 'org-vpp8';
    const client = clientAs(org);
    const tills = [await tillOf(app, org, { client }), await tillOf(app, org, { client })];
    const { customer, voucher } = await voucherFor(client, org);
    const cup = tills[0]?.coffee ?? { id: '', name: 'Coffee', price: 4_000 };
    const ask = { buyerType: 'customer', buyerId: customer.id, lines: [lineOf(cup, 1)] };

    // Reads side by side first, so each push finds a connection open and they truly overlap.
    const warm = () => Promise.all([...tills, ...tills].map((till) => till.vouchers(ask)));

    await warm();

    const picked = await Promise.all(
      tills.map((till, index) =>
        till.push(
          orderOf(`v${index}`, customer.id, [lineOf(till.tea, 2, 1_000)], {
            voucherId: voucher.id,
          }),
        ),
      ),
    );

    expect(picked.flat().filter((saved) => saved.id)).toHaveLength(1);
    expect(picked.flat().flatMap((saved) => saved.error ?? [])).toEqual([
      'This voucher is held by another sale',
    ]);
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      uses: [{ redeemedAt: null }],
    });

    // Two orders of two cups against two free cups: both are taken, the cups only once.
    const freeCoffee = await client.voucherCampaigns.create(
      bonusCampaign({ bonusProductId: cup.id }),
    );

    const [bonus = ''] = (await issueTo(client, freeCoffee.id, [customer.id])).issued;

    await warm();

    const both = await Promise.all(
      tills.map((till, index) => till.push(orderOf(`c${index}`, customer.id, [lineOf(cup, 2)]))),
    );

    expect(both.flat().map((saved) => saved.error)).toEqual([undefined, undefined]);

    const { uses } = await client.vouchers.get({ id: bonus });

    expect(uses.reduce((sum, use) => sum + use.quantity, 0)).toBe(2);
  });
});
