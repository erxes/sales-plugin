import type * as Sdk from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { papaDeliveries } from '#/db/schema/papa.ts';
import { startApp } from '#/test/app.ts';
import { clientAs, pipelineWith } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';
import { FAKE_PAPA_SECRET, papaControl } from '#/test/fake-papa.ts';
import { deliverJobs } from '#/test/jobs.ts';

// Core signs jobs; here the token `core` stands for a valid signature.
vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();
  const contract = await import('@erxes/core-contract');

  return {
    ...sdk,
    verifyCoreJob: async (authorization: string | undefined | null, body: string) => {
      if (authorization !== 'Bearer core') throw new Error('invalid signature');

      return contract.PluginJobDelivery.parse(JSON.parse(body));
    },
  };
});

const app = await startApp();

afterAll(app.close);

const Saved = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

/** Core running the cron job `papa.refresh` for the organisation, its deliveries due now. */
const runRefresh = async (orgId: string) => {
  await withOrg(orgId, (tx) => tx.update(papaDeliveries).set({ checkedAt: null }));

  const response = await fetch(`${app.url}/api/jobs/papa.refresh`, {
    method: 'POST',
    headers: { authorization: 'Bearer core', 'content-type': 'application/json' },
    body: JSON.stringify({ jobId: '1', orgId, name: 'papa.refresh', attempt: 1, payload: {} }),
  });

  return response.status;
};

const setUp = async (orgId: string, papaConfig: Record<string, unknown> = {}) => {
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

  return { client, stage, till, push, delivery, dealStage, quoted };
};

describe('papa', () => {
  it('keeps the Papa secret on the server and refuses a wrong one', async () => {
    const client = clientAs('org-pa1');

    await expect(client.papa.account()).resolves.toBeNull();
    await expect(
      client.papa.saveAccount({ environment: 'test', clientId: 'client-1', clientSecret: 'wrong' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });

    const saved = await client.papa.saveAccount({
      environment: 'test',
      clientId: 'client-1',
      clientSecret: FAKE_PAPA_SECRET,
    });

    expect(saved).toMatchObject({ clientId: 'client-1', staffId: 'staff-1', hasSecret: true });
    expect(saved).not.toHaveProperty('clientSecret');
    expect(saved).not.toHaveProperty('accessToken');

    // Left out, the saved secret stays.
    await expect(
      client.papa.saveAccount({ environment: 'test', clientId: 'client-1' }),
    ).resolves.toMatchObject({ hasSecret: true });
    await expect(clientAs('org-pa1-other').papa.account()).resolves.toBeNull();
    await expect(client.papa.choices()).resolves.toMatchObject({
      locations: [{ id: '7', name: 'Хан-Уул' }],
      categories: [{ id: 'cat-1', name: 'Хоол' }],
    });
  });

  it('prices, sends and follows a delivery, moving its deal step by step', async () => {
    const { client, stage, push, delivery, dealStage, quoted } = await setUp('org-pa2');
    const [order] = await push(delivery('a'));
    const orderId = order?.id ?? '';

    const priced = await quoted(orderId);

    // ₮5,000 in the smallest unit.
    expect(priced).toMatchObject({
      status: 'QUOTED',
      price: 500_000,
      distance: '3.2',
      size: 'SMALL',
    });
    expect(await dealStage(orderId)).toBeNull();

    const sent = await client.papa.send({ orderId, receiverName: 'Saraa' });

    expect(sent).toMatchObject({
      status: 'CONFIRM',
      receiverPhone: '99112233',
      receiverName: 'Saraa',
    });
    expect(sent.note).toBe('Хүлээн авагч: Saraa\nCall first\nБараа: Tea ×2');
    expect(await papaControl.ordersFor(orderId)).toMatchObject([
      {
        id: sent.papaOrderId,
        other_receive_phone: '99112233',
        car_type: ['PASSANGER_CAR', 'ON_FOOT', 'MOPED', 'BICYCLE'],
      },
    ]);
    // The deal is made as Papa takes the delivery, before the till marks the order done.
    expect(await dealStage(orderId)).toBe(stage(1));

    await papaControl.move(sent.papaOrderId ?? '', 'START');

    const started = await client.papa.refresh({ orderId });

    expect(started).toMatchObject({
      status: 'START',
      driverName: 'D Bat',
      driverLatitude: 47.91,
      carPlate: '1234УБА',
      shippingId: `ship-${sent.papaOrderId ?? ''}`,
      endPincode: '9876',
    });
    expect(await dealStage(orderId)).toBe(stage(2));

    await papaControl.move(sent.papaOrderId ?? '', 'END');
    expect(await runRefresh('org-pa2')).toBe(204);

    const ended = await client.papa.delivery({ orderId });

    // Papa dropped the driver; the last one seen stays.
    expect(ended).toMatchObject({ status: 'END', driverName: 'D Bat', driverLatitude: null });
    expect(ended?.deliveredAt).toBeInstanceOf(Date);
    expect(await dealStage(orderId)).toBe(stage(3));

    // The till marks it done later: the deal it has stays the one deal.
    const { deliveryDealId } = await client.posOrders.get({ id: orderId });

    await push(
      delivery('a', { status: 'done', paidAt: '2026-11-20T02:05:00Z', cashAmount: 10_000 }),
    );
    expect((await client.posOrders.get({ id: orderId })).deliveryDealId).toBe(deliveryDealId);

    const now = Date.now();

    const report = await client.papa.report({
      from: new Date(now - 86_400_000).toISOString(),
      to: new Date(now + 86_400_000).toISOString(),
    });

    expect(report.totals).toMatchObject({
      sent: 1,
      delivered: 1,
      inProgress: 0,
      revenue: 10_000,
      papaCost: 500_000,
    });
  });

  it('cancels a delivery with why, and moves its deal to cancelled', async () => {
    const { client, stage, push, delivery, dealStage, quoted } = await setUp('org-pa3');
    const [order] = await push(delivery('b'));
    const orderId = order?.id ?? '';

    await quoted(orderId);
    await client.papa.send({ orderId });

    const cancelled = await client.papa.cancel({ orderId, reason: 'The buyer changed their mind' });

    expect(cancelled).toMatchObject({
      status: 'USER_CANCELLED',
      cancelReason: 'The buyer changed their mind',
      cancelledBy: 'user-org-pa3',
    });
    expect(cancelled.closedAt).toBeInstanceOf(Date);
    expect(await dealStage(orderId)).toBe(stage(4));

    // Ended: it can be priced and sent again, as a new Papa order.
    await expect(quoted(orderId)).resolves.toMatchObject({ status: 'QUOTED', papaOrderId: null });
  });

  it('finds the order a lost answer left behind instead of making a second', async () => {
    const { client, push, delivery, quoted } = await setUp('org-pa4');
    const [order] = await push(delivery('c'));
    const orderId = order?.id ?? '';

    await quoted(orderId);
    await papaControl.loseCreateAnswer();

    const sent = await client.papa.send({ orderId });
    const made = await papaControl.ordersFor(orderId);

    expect(made).toHaveLength(1);
    expect(sent).toMatchObject({
      status: 'CONFIRM',
      papaOrderId: made[0]?.id,
      createUncertain: false,
    });
  });

  it('sends a paid delivery on its own, or keeps what it lacked', async () => {
    const { client, push, delivery } = await setUp('org-pa5', { autoSend: true });
    const paid = { paidAt: '2026-11-20T02:05:00Z', status: 'complete', cashAmount: 10_000 };

    const [whole] = await push(delivery('d', paid));

    const [noPhone] = await push(
      delivery('e', {
        ...paid,
        deliveryInfo: { address: 'Somewhere', location: { lat: 47.9, lng: 106.9 } },
      }),
    );

    expect(await deliverJobs(app, 'org-pa5', 'papa.send')).toEqual([204, 204]);

    await expect(client.papa.delivery({ orderId: whole?.id ?? '' })).resolves.toMatchObject({
      status: 'CONFIRM',
      autoSend: 'sent',
    });
    await expect(client.papa.delivery({ orderId: noPhone?.id ?? '' })).resolves.toMatchObject({
      status: 'DRAFT',
      autoSend: 'skipped',
      autoSendMissing: ['phone'],
    });

    // Delivered again, the job sends nothing twice.
    expect(await deliverJobs(app, 'org-pa5', 'papa.send')).toEqual([204, 204]);
    expect(await papaControl.ordersFor(whole?.id ?? '')).toHaveLength(1);
  });

  it('refuses members without the Papa permissions, and other organisations', async () => {
    const { push, delivery } = await setUp('org-pa6');
    const [order] = await push(delivery('f'));
    const orderId = order?.id ?? '';
    const viewer = clientAs('org-pa6', [permission('papa.view')]);

    await expect(viewer.papa.delivery({ orderId })).resolves.toBeNull();
    await expect(
      viewer.papa.quote({ orderId, address: 'X', latitude: 47.9, longitude: 106.9 }),
    ).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(
      viewer.papa.saveAccount({ environment: 'test', clientId: 'x' }),
    ).rejects.toMatchObject({
      code: 'FORBIDDEN',
    });
    await expect(
      clientAs('org-pa6-other').papa.quote({
        orderId,
        address: 'X',
        latitude: 47.9,
        longitude: 106.9,
      }),
    ).rejects.toMatchObject({ code: 'NOT_FOUND' });

    const rows = await withOrg('org-pa6-other', (tx) =>
      tx.select().from(papaDeliveries).where(eq(papaDeliveries.orderId, orderId)),
    );

    expect(rows).toEqual([]);
  });
});
