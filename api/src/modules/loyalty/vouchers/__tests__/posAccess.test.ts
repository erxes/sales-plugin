import { afterAll, afterEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { atTime, bonusCampaign, customerIn, day, issueTo, now, voucherFor } from './helpers.ts';
import { lineOf, orderOf, tillOf } from './till.ts';

// Who a till's vouchers are for: a POS that takes them, its own orders, its organisation, and the
// buyer whose they are while they work.

const app = await startApp();

afterAll(app.close);

afterEach(() => {
  vi.useRealTimers();
});

const Config = z.object({ pos: z.object({ acceptVouchers: z.boolean() }) });

describe('who can use vouchers at a till', () => {
  it('refuses vouchers on a POS that does not take them, until its settings do', async () => {
    const org = 'org-vpa1';
    const till = await tillOf(app, org, { acceptVouchers: false });
    const { client, tea, coffee } = till;
    const { customer, voucher } = await voucherFor(client, org);

    const freeCoffee = await client.voucherCampaigns.create(
      bonusCampaign({ bonusProductId: coffee.id }),
    );

    const [bonus = ''] = (await issueTo(client, freeCoffee.id, [customer.id])).issued;
    const lines = [lineOf(tea, 2, 1_000), lineOf(coffee, 2)];
    const ask = { buyerType: 'customer', buyerId: customer.id, lines };
    const refusal = { status: 400, message: 'This POS does not take vouchers' };

    await expect(till.refused('/vouchers/buyer', ask)).resolves.toEqual(refusal);
    await expect(
      till.refused('/vouchers/check', { ...ask, voucherId: voucher.id }),
    ).resolves.toEqual(refusal);
    await expect(
      till.push(orderOf('a', customer.id, lines, { voucherId: voucher.id })),
    ).resolves.toEqual([{ clientId: 'a', error: refusal.message }]);

    // Without one the order is taken, and the buyer keeps their free units for a till taking them.
    const [a] = await till.push(orderOf('a', customer.id, lines));

    expect(a?.id).toBeTypeOf('string');
    await expect(client.vouchers.get({ id: bonus })).resolves.toMatchObject({ uses: [] });
    expect(Config.parse((await till.call('/config')).json).pos.acceptVouchers).toBe(false);

    await client.pos.update({ id: till.posId, name: 'Till', acceptVouchers: true });

    expect(Config.parse((await till.call('/config')).json).pos.acceptVouchers).toBe(true);
    await expect(
      till.push(orderOf('a', customer.id, lines, { voucherId: voucher.id })),
    ).resolves.toEqual([{ clientId: 'a', id: a?.id }]);
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'held',
    });
    await expect(client.vouchers.get({ id: bonus })).resolves.toMatchObject({
      uses: [{ targetId: a?.id, quantity: 2 }],
    });
  });

  it('keeps another POS’s order and another organisation’s vouchers out of reach', async () => {
    const org = 'org-vpa2';
    const client = clientAs(org);
    const one = await tillOf(app, org, { client });
    const two = await tillOf(app, org, { client });
    const { customer, voucher } = await voucherFor(client, org);
    const lines = [lineOf(one.tea, 2, 1_000)];
    const buyer = { buyerType: 'customer', buyerId: customer.id };

    await one.push(orderOf('a', customer.id, lines, { voucherId: voucher.id }));

    // The other till's order "a" is its own, not the one holding the voucher.
    await expect(
      two.refused('/vouchers/check', { ...buyer, orderId: 'a', voucherId: voucher.id, lines }),
    ).resolves.toEqual({ status: 400, message: 'This voucher is held by another sale' });
    await expect(two.vouchers({ ...buyer, orderId: 'a', lines })).resolves.toMatchObject({
      discounts: [
        { id: voucher.id, pickable: false, reason: 'This voucher is held by another sale' },
      ],
    });
    await expect(two.call('/orders/cancel', { id: 'a' })).resolves.toEqual({
      status: 200,
      json: { clientId: 'a' },
    });
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'held',
    });

    // Another organisation's till finds neither the voucher nor the buyer's vouchers.
    const elsewhere = await tillOf(app, 'org-vpa3');

    await expect(
      elsewhere.refused('/vouchers/check', { ...buyer, voucherId: voucher.id, lines }),
    ).resolves.toEqual({ status: 404, message: 'No such voucher' });
    await expect(elsewhere.vouchers({ ...buyer, lines })).resolves.toEqual({
      discounts: [],
      bonuses: [],
    });
    await expect(
      elsewhere.push(orderOf('a', customer.id, lines, { voucherId: voucher.id })),
    ).resolves.toEqual([{ clientId: 'a', error: 'No such voucher' }]);
  });

  it('refuses on a push a voucher that is someone else’s, the buyer’s missing, or expired', async () => {
    const org = 'org-vpa4';
    const till = await tillOf(app, org);
    const { client, tea } = till;
    const lines = [lineOf(tea, 2, 1_000)];
    const { voucher } = await voucherFor(client, org);

    const expired = await atTime(new Date(now - 40 * day), async () => {
      const given = await voucherFor(client, org, { validityCount: 1, validityUnit: 'day' });

      return given.voucher.id;
    });

    const expiredOwner = (await client.vouchers.get({ id: expired })).ownerId;

    await expect(
      till.push(
        orderOf('a', customerIn(org, 'Dorj').id, lines, { voucherId: voucher.id }),
        orderOf('b', null, lines, { voucherId: voucher.id }),
        orderOf('c', expiredOwner, lines, { voucherId: expired }),
      ),
    ).resolves.toEqual([
      {
        clientId: 'a',
        error: 'This voucher belongs to another customer: only their sales can use it',
      },
      {
        clientId: 'b',
        error: 'This voucher belongs to one customer: add them to the sale to use it',
      },
      { clientId: 'c', error: 'This voucher has expired' },
    ]);
    await expect(client.vouchers.get({ id: voucher.id })).resolves.toMatchObject({
      status: 'new',
      uses: [],
    });
  });
});
