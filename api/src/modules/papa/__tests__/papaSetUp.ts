import { z } from 'zod';
import type { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { FAKE_PAPA_SECRET } from '#/test/fake-papa-store.ts';

// The Papa tests' organisation: a pipeline with a stage per step, the Papa account on the fake
// Papa server, a till delivering with Papa, and helpers to push and price its delivery orders.

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

export const papaSetUp = async (
  app: Awaited<ReturnType<typeof startApp>>,
  orgId: string,
  papaConfig: Record<string, unknown> = {},
) => {
  const client = clientAs(orgId);

  const { pipeline, stages } = await pipelineWith(client, [
    'New',
    'Sent',
    'On the way',
    'Delivered',
    'Cancelled',
    'Failed',
  ]);

  const stage = (index: number) => stages[index]?.id ?? '';
  const tea = await addProduct(orgId, { name: 'Tea', price: 5_000 });
  const fee = await addProduct(orgId, { name: 'Delivery', price: 10_000 });

  await client.papa.saveAccount({
    environment: 'test',
    clientId: 'client-1',
    clientSecret: FAKE_PAPA_SECRET,
  });

  const till = await client.pos.create({ name: 'Till' });

  await client.pos.update({
    id: till.id,
    name: 'Till',
    deliveryConfig: {
      productId: fee.id,
      pipelineId: pipeline.id,
      stageId: stage(0),
      papa: {
        enabled: true,
        addressId: 'addr-1',
        categoryId: 'cat-1',
        conditionId: 'cond-1',
        stages: {
          sent: stage(1),
          inTransit: stage(2),
          delivered: stage(3),
          cancelled: stage(4),
          failed: stage(5),
        },
        ...papaConfig,
      },
    },
  });

  const push = async (...orders: Record<string, unknown>[]) =>
    Saved.parse((await app.callPos(till.token, '/orders', { orders })).json).orders;

  const delivery = (id: string, fields: Record<string, unknown> = {}) => ({
    id,
    number: `D-${id}`,
    type: 'delivery',
    createdAt: '2026-11-20T02:00:00Z',
    deliveryInfo: {
      address: 'Khan-Uul, 15th khoroo',
      phone: '+976 9911-2233',
      location: { lat: 47.9, lng: 106.9 },
      description: 'Call first',
    },
    lines: [{ productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000 }],
    ...fields,
  });

  /** The order's delivery deal and the stage it is in. */
  const dealStage = async (orderId: string) => {
    const { deliveryDealId } = await client.posOrders.get({ id: orderId });

    return deliveryDealId ? (await client.deals.get({ id: deliveryDealId })).stageId : null;
  };

  const quoted = async (orderId: string) =>
    client.papa.quote({
      orderId,
      address: 'Khan-Uul, 15th khoroo',
      latitude: 47.9,
      longitude: 106.9,
    });

  return { client, stage, till, push, delivery, dealStage, quoted, tea, fee };
};
