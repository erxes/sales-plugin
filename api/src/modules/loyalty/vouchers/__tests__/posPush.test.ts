import { afterAll, describe, expect, it } from 'vite-plus/test';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import { startApp } from '#/test/app.ts';
import { eventsOf } from '#/test/client.ts';
import { customerIn, discountCampaign, issueTo, voucherFor } from './helpers.ts';
import { lineOf, orderOf, paidFor, returnedFor, tillOf } from './till.ts';

// What a pushed order does to the discount voucher picked on it: held while the order is open,
// swapped, dropped or no longer the buyer's, used once it is paid, given back by a return.

const app = await startApp();

afterAll(app.close);

describe('a discount voucher on a POS order', () => {
  it('holds the picked voucher for the order, refuses it to another, and lets it go on a swap', async () => {
    const org = 'org-vpp1';
    const till = await tillOf(app, org);
    const { client, tea } = till;
    const { customer, campaign, voucher: first } = await voucherFor(client, org);
    const [second = ''] = (await issueTo(client, campaign.id, [customer.id])).issued;
    const lines = [lineOf(tea, 2, 1_000)];

    const [a] = await till.push(orderOf('a', customer.id, lines, { voucherId: first.id }));

    expect(a?.error).toBeUndefined();
    await expect(client.vouchers.get({ id: first.id })).resolves.toMatchObject({
      status: 'held',
      uses: [{ targetType: 'pos_order', targetId: a?.id, quantity: 1, redeemedAt: null }],
    });

    // Another order is refused it; pushing the first again changes nothing.
    await expect(
      till.push(orderOf('b', customer.id, lines, { voucherId: first.id })),
    ).resolves.toEqual([{ clientId: 'b', error: 'This voucher is held by another sale' }]);
    await till.push(orderOf('a', customer.id, lines, { voucherId: first.id }));

    // An order has one voucher: another lets the first go, and none lets that one go.
    await till.push(orderOf('a', customer.id, lines, { voucherId: second }));
    await expect(client.vouchers.get({ id: first.id })).resolves.toMatchObject({
      status: 'new',
      uses: [],
    });
    await expect(client.vouchers.get({ id: second })).resolves.toMatchObject({ status: 'held' });

    await till.push(orderOf('a', customer.id, [lineOf(tea, 2)]));
    await expect(client.vouchers.get({ id: second })).resolves.toMatchObject({
      status: 'new',
      uses: [],
    });

    const { history } = await client.vouchers.get({ id: first.id });

    expect(history.map((row) => [row.action, row.targetId, row.createdBy])).toEqual([
      ['issued', null, `user-${org}`],
      ['held', a?.id, `pos:${till.posId}`],
      ['released', a?.id, `pos:${till.posId}`],
    ]);
  });

  it('lets go of a voucher that is no longer the buyer’s, and refuses it to the new buyer', async () => {
    const org = 'org-vpp2';
    const till = await tillOf(app, org);
    const { client, tea } = till;
    const { customer, voucher } = await voucherFor(client, org);
    const other = customerIn(org, 'Dorj');
    const lines = [lineOf(tea, 2, 1_000)];

    await till.push(orderOf('a', customer.id, lines, { voucherId: voucher.id }));

    await expect(
      till.push(orderOf('a', other.id, lines, { voucherId: voucher.id })),
    ).resolves.toEqual([
      {
        clientId: 'a',
        error: 'This voucher belongs to another customer: only their sales can use it',
      },
    ]);
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'held',
    });

    // The till's check says the same, though the order holds it.
    await expect(
      till.refused('/vouchers/check', {
        buyerType: 'customer',
        buyerId: other.id,
        orderId: 'a',
        voucherId: voucher.id,
        lines,
      }),
    ).resolves.toEqual({
      status: 400,
      message: 'This voucher belongs to another customer: only their sales can use it',
    });

    await till.push(orderOf('a', other.id, [lineOf(tea, 2)]));
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'new',
      uses: [],
    });
  });

  it('uses the voucher once when the order is paid, keeps it on the order, and a return gives it back', async () => {
    const org = 'org-vpp3';
    const till = await tillOf(app, org);
    const { client, tea } = till;
    const { customer, campaign, voucher } = await voucherFor(client, org);
    const [other = ''] = (await issueTo(client, campaign.id, [customer.id])).issued;
    const lines = [lineOf(tea, 2, 1_000)];
    const [a] = await till.push(orderOf('a', customer.id, lines, { voucherId: voucher.id }));
    const paid = orderOf('a', customer.id, lines, { voucherId: voucher.id, ...paidFor(lines) });

    await till.push(paid);

    const used = await client.vouchers.get({ id: voucher.id });

    expect(used).toMatchObject({ status: 'used', state: 'used', uses: [{ targetId: a?.id }] });
    expect(used.usedAt).toBeInstanceOf(Date);
    expect(used.uses[0]?.redeemedAt).toBeInstanceOf(Date);
    await expect(client.posOrders.get({ id: a?.id ?? '' })).resolves.toMatchObject({
      totalAmount: 9_000,
      lines: [{ discount: 1_000, amount: 9_000 }],
    });

    // Moving along uses nothing more; its voucher stays the one it was paid with.
    await expect(till.push({ ...paid, status: 'done' })).resolves.toEqual([
      { clientId: 'a', id: a?.id },
    ]);
    await expect(till.push({ ...paid, voucherId: other })).resolves.toEqual([
      {
        clientId: 'a',
        error: "Order N-a is paid, so its voucher can't change: return it and take a new order",
      },
    ]);
    await expect(
      till.push(orderOf('b', customer.id, lines, { voucherId: voucher.id })),
    ).resolves.toEqual([{ clientId: 'b', error: 'This voucher is already used' }]);

    const returned = { ...paid, ...returnedFor(lines) };

    await till.push(returned);
    await expect(till.push(returned)).resolves.toEqual([{ clientId: 'a', id: a?.id }]);
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'new',
      usedAt: null,
      uses: [],
    });
    expect(
      (await client.vouchers.get({ id: voucher.id })).history.map((row) => row.action),
    ).toEqual(['issued', 'held', 'used', 'returned']);

    // Both show on the order's timeline.
    const onOrder = (await eventsOf(org)).filter(
      (event) => event.entityId === a?.id && event.type.startsWith('sales.loyalty.'),
    );

    expect(onOrder.map((event) => [event.type, event.entityType])).toEqual([
      [LOYALTY_EVENTS.voucherUsed, 'sales.pos_order'],
      [LOYALTY_EVENTS.voucherReturned, 'sales.pos_order'],
    ]);
  });

  it('refuses a paid order whose lines don’t take off what its vouchers do', async () => {
    const org = 'org-vpp4';
    const till = await tillOf(app, org);
    const { client, tea, coffee } = till;
    const { customer, voucher } = await voucherFor(client, org);
    const full = [lineOf(tea, 2)];

    await expect(
      till.push(orderOf('a', customer.id, full, { voucherId: voucher.id, ...paidFor(full) })),
    ).resolves.toEqual([
      {
        clientId: 'a',
        error: 'The vouchers take 1000 off Tea, but the line takes 0: check them again',
      },
    ]);
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'new',
      uses: [],
    });
    await expect(client.posOrders.list({ posId: till.posId })).resolves.toMatchObject({
      items: [],
    });

    // A voucher that takes nothing off the order is never used for nothing.
    const coffeeOnly = await client.voucherCampaigns.create(
      discountCampaign({ title: 'Coffee lover', restrictions: { productIds: [coffee.id] } }),
    );

    const [cup = ''] = (await issueTo(client, coffeeOnly.id, [customer.id])).issued;

    await expect(
      till.push(orderOf('a', customer.id, full, { voucherId: cup, ...paidFor(full) })),
    ).resolves.toEqual([{ clientId: 'a', error: 'This voucher takes nothing off this order' }]);

    // A till rounding the percent its own way may take off one unit less.
    const rounded = [lineOf(tea, 2, 999)];

    const [saved] = await till.push(
      orderOf('a', customer.id, rounded, { voucherId: voucher.id, ...paidFor(rounded) }),
    );

    await expect(client.posOrders.get({ id: saved?.id ?? '' })).resolves.toMatchObject({
      totalAmount: 9_001,
      lines: [{ discount: 999, amount: 9_001 }],
    });
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'used',
    });
  });

  it('uses the vouchers of an order paid before it reached sales, and none of one returned first', async () => {
    const org = 'org-vpp6';
    const till = await tillOf(app, org);
    const { client, tea } = till;
    const { customer, campaign, voucher } = await voucherFor(client, org);
    const [second = ''] = (await issueTo(client, campaign.id, [customer.id])).issued;
    const lines = [lineOf(tea, 2, 1_000)];

    await till.push(orderOf('a', customer.id, lines, { voucherId: voucher.id, ...paidFor(lines) }));
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'used',
    });

    // Held while open, then paid and returned before the paid push came: nothing was used.
    await till.push(orderOf('b', customer.id, lines, { voucherId: second }));

    const returned = orderOf('b', customer.id, lines, { voucherId: second, ...paidFor(lines) });

    await till.push({ ...returned, ...returnedFor(lines) });
    await expect(client.vouchers.get({ id: second })).resolves.toMatchObject({
      status: 'new',
      uses: [],
    });
  });
});
