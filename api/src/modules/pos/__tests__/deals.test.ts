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

  /** The deal the order became, of either kind. */
  const dealOf = async (orderId: string | undefined, kind: 'dealId' | 'deliveryDealId') =>
    client.deals.get({ id: (await client.posOrders.get({ id: orderId ?? '' }))[kind] ?? '' });

  const paid = { paidAt: '2026-11-20T02:05:00Z', status: 'complete', cashAmount: 12_000 };

  return {
    client,
    pipeline,
    stages,
    tea,
    posId: created.id,
    createdBy: created.createdBy,
    push,
    order,
    dealOf,
    paid,
  };
};

describe('pos order deals', () => {
  it('makes a deal of each paid order once, at its prices, for its buyer', async () => {
    const { client, pipeline, stages, tea, posId, createdBy, push, order, dealOf, paid } =
      await setUp('org-pd1');

    const sold = stages[0]?.id ?? '';

    // The pipeline takes cards by hand and QPay online.
    await client.pipelines.update({
      id: pipeline.id,
      name: pipeline.name,
      stages: stages.map(({ id, name, probability }) => ({ id, name, probability })),
      paymentTypes: [
        { type: 'card', title: 'Card' },
        { type: 'qpay', title: 'QPay', online: true },
      ],
    });
    await client.pos.update({ id: posId, name: 'Till', cardsConfig: { stageId: sold } });

    // Unpaid: no deal yet.
    const [open] = await push(order('a'));

    expect((await client.posOrders.get({ id: open?.id ?? '' })).dealId).toBeNull();

    const mixed = {
      ...paid,
      cashAmount: 9_000,
      paidAmounts: [
        { type: 'card', amount: 2_000 },
        { type: 'qpay', amount: 1_000 },
      ],
    };

    await push(order('a', mixed));
    await push(order('a', { ...mixed, status: 'done' }));

    const deal = await dealOf(open?.id, 'dealId');
    const { items } = await client.deals.list({ stageId: sold });

    expect(items.map(({ id }) => id)).toEqual([deal.id]);
    expect(deal).toMatchObject({
      name: 'POS order N-a',
      description: 'Ring twice',
      customerId: 'cust-1',
      companyId: null,
    });
    // Cash and what its pipeline takes by hand; QPay was paid online.
    expect(deal.payments).toEqual({ cash: 9_000, card: 2_000 });
    expect(deal.watcherIds).toEqual([createdBy]);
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

    // A company's order is the company's deal.
    const [firm] = await push(order('b', { ...paid, buyerType: 'company', buyerId: 'comp-1' }));

    await expect(dealOf(firm?.id, 'dealId')).resolves.toMatchObject({
      customerId: null,
      companyId: 'comp-1',
    });
  });

  it('makes a deal of a delivery once done, with where it goes', async () => {
    const { client, stages, posId, createdBy, push, order, dealOf, paid } = await setUp('org-pd2');
    const [sold, onTheWay] = stages.map(({ id }) => id);

    await client.pos.update({
      id: posId,
      name: 'Till',
      cardsConfig: { stageId: sold },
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

    const deal = await dealOf(id, 'deliveryDealId');

    expect(deal).toMatchObject({
      name: 'Delivery N-d',
      stageId: onTheWay,
      description: 'Ring twice\n3rd khoroo, 12-4\n99112233',
      assignedUserIds: ['driver-1'],
      customerId: 'cust-1',
    });
    expect(deal.properties).toEqual({ 'field-location': '47.92,106.93' });
    expect(deal.watcherIds).toEqual([createdBy, 'dispatch-1']);
    // Its payment is on the paid order's own deal, which gets none of the delivery's watchers.
    expect(deal.payments).toEqual({});
    await expect(dealOf(id, 'dealId')).resolves.toMatchObject({
      stageId: sold,
      payments: { cash: 12_000 },
      watcherIds: [createdBy],
    });

    // Done again after a redo: still the one deal.
    await push({ ...delivery, status: 'reDoing' }, { ...delivery, status: 'done' });

    expect((await client.deals.list({ stageId: onTheWay })).items).toHaveLength(1);

    // With no location, the deal's location property stays unset.
    const [plain] = await push(order('e', { ...paid, type: 'delivery', status: 'done' }));

    expect((await dealOf(plain?.id, 'deliveryDealId')).properties).toEqual({});
  });

  it("still saves the order when its deal can't be made", async () => {
    const { client, posId, push, order, paid } = await setUp('org-pd3');

    await client.pos.update({ id: posId, name: 'Till', cardsConfig: { stageId: 'stage-gone' } });

    const [saved] = await push(order('x', paid));

    expect(saved?.error).toBeUndefined();
    expect((await client.posOrders.get({ id: saved?.id ?? '' })).dealId).toBeNull();
  });
});
