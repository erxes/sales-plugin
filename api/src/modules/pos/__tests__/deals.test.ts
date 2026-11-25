import { afterAll, describe, expect, it } from 'vite-plus/test';
import { z } from 'zod';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { startApp } from '#/test/app.ts';
import { addProduct } from '#/test/fake-core.ts';

const app = await startApp();

afterAll(app.close);

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

const setUp = async (orgId: string) => {
  const client = clientAs(orgId);
  const { pipeline, stages } = await pipelineWith(client, ['Sold', 'On the way']);
  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });
  const created = await client.pos.create({ name: 'Till' });

  const push = async (...orders: Record<string, unknown>[]) =>
    Saved.parse((await app.callPos(created.token, '/orders', { orders })).json).orders;

  const order = (id: string, fields: Record<string, unknown> = {}) => ({
    id,
    number: `N-${id}`,
    createdAt: '2026-11-20T02:00:00Z',
    buyerType: 'customer',
    buyerId: 'cust-1',
    description: 'Ring twice',
    lines: [
      { productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000, discount: 1_000 },
      { productId: 'p-gone', name: 'Old cake', quantity: 1, unitPrice: 3_000 },
    ],
    ...fields,
  });

  const paid = { paidAt: '2026-11-20T02:05:00Z', status: 'complete', cashAmount: 12_000 };

  return { client, pipeline, stages, tea, posId: created.id, push, order, paid };
};

describe('pos order deals', () => {
  it('makes a deal of each paid order once, at its prices, for its buyer', async () => {
    const { client, stages, tea, posId, push, order, paid } = await setUp('org-pd1');
    const sold = stages[0]?.id ?? '';

    await client.pos.update({ id: posId, name: 'Till', cardsConfig: { stageId: sold } });

    // Unpaid: no deal yet.
    const [open] = await push(order('a'));

    expect((await client.posOrders.get({ id: open?.id ?? '' })).dealId).toBeNull();

    await push(order('a', paid));
    await push(order('a', { ...paid, status: 'done' }));

    const { dealId } = await client.posOrders.get({ id: open?.id ?? '' });
    const { items } = await client.deals.list({ stageId: sold });

    expect(items.map((deal) => deal.id)).toEqual([dealId]);

    const deal = await client.deals.get({ id: dealId ?? '' });

    expect(deal).toMatchObject({
      name: 'POS order N-a',
      description: 'Ring twice',
      customerId: 'cust-1',
      payments: { cash: 12_000 },
    });
    expect(
      deal.lines.map(({ productId, name, quantity, unitPrice, discount }) => ({
        productId,
        name,
        quantity,
        unitPrice,
        discount,
      })),
    ).toEqual([
      { productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000, discount: 1_000 },
      { productId: null, name: 'Old cake', quantity: 1, unitPrice: 3_000, discount: 0 },
    ]);
  });

  it('makes a deal of a delivery once done, with where it goes', async () => {
    const { client, stages, posId, push, order, paid } = await setUp('org-pd2');
    const onTheWay = stages[1]?.id ?? '';

    await client.pos.update({
      id: posId,
      name: 'Till',
      deliveryConfig: {
        stageId: onTheWay,
        assignedUserIds: ['driver-1'],
        watcherIds: ['dispatch-1'],
        locationFieldId: 'field-location',
      },
    });

    const delivery = order('d', {
      ...paid,
      type: 'delivery',
      status: 'doing',
      deliveryInfo: {
        address: '3rd khoroo, 12-4',
        phone: '99112233',
        location: { lat: 47.92, lng: 106.93 },
      },
    });

    const [taken] = await push(delivery);
    const id = taken?.id ?? '';

    expect((await client.posOrders.get({ id })).deliveryDealId).toBeNull();

    await push({ ...delivery, status: 'done' });

    const { deliveryDealId, dealId } = await client.posOrders.get({ id });
    const deal = await client.deals.get({ id: deliveryDealId ?? '' });

    // No sale stage set: only the delivery deal.
    expect(dealId).toBeNull();
    expect(deal).toMatchObject({
      name: 'Delivery N-d',
      stageId: onTheWay,
      description: 'Ring twice\n3rd khoroo, 12-4\n99112233',
      assignedUserIds: ['driver-1'],
      customerId: 'cust-1',
      properties: { 'field-location': '47.92,106.93' },
      payments: {},
    });
    expect(deal.watcherIds).toContain('dispatch-1');

    // Done again after a redo: still the one deal.
    await push({ ...delivery, status: 'reDoing' }, { ...delivery, status: 'done' });

    expect((await client.deals.list({ stageId: onTheWay })).items).toHaveLength(1);
  });

  it("still saves the order when its deal can't be made", async () => {
    const { client, posId, push, order, paid } = await setUp('org-pd3');

    await client.pos.update({ id: posId, name: 'Till', cardsConfig: { stageId: 'stage-gone' } });

    const [saved] = await push(order('x', paid));

    expect(saved?.error).toBeUndefined();
    expect((await client.posOrders.get({ id: saved?.id ?? '' })).dealId).toBeNull();
  });
});
