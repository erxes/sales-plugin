import { afterAll, describe, expect, it } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { papaControl } from '#/test/fake-papa.ts';
import { papaSetUp } from './papaSetUp.ts';

// The deliveries list and what DTS asked for beyond 3.x: the buyer's delivery fee, and a pin staff
// fixed staying on the order.

const app = await startApp();

afterAll(app.close);

describe('papa deliveries', () => {
  it('lists each delivery with the buyer fee, and keeps a pin staff fixed on the order', async () => {
    const { client, push, delivery, tea, fee } = await papaSetUp(app, 'org-pa7');

    const [order] = await push(
      delivery('g', {
        lines: [
          { productId: tea.id, name: 'Tea', quantity: 2, unitPrice: 5_000 },
          { productId: fee.id, name: 'Delivery', quantity: 1, unitPrice: 10_000 },
        ],
      }),
    );

    const orderId = order?.id ?? '';

    // Staff move the pin before pricing: the order keeps it.
    await client.papa.quote({
      orderId,
      address: 'Zaisan, 11th khoroo',
      latitude: 47.88,
      longitude: 106.92,
    });
    await expect(client.posOrders.get({ id: orderId })).resolves.toMatchObject({
      deliveryInfo: {
        address: 'Zaisan, 11th khoroo',
        location: { lat: 47.88, lng: 106.92 },
        phone: '+976 9911-2233',
      },
    });

    const sent = await client.papa.send({ orderId, receiverName: 'Saraa' });

    await papaControl.move(sent.papaOrderId ?? '', 'START');
    await client.papa.refresh({ orderId });
    await papaControl.move(sent.papaOrderId ?? '', 'END');
    await client.papa.refresh({ orderId });

    const page = await client.papa.list({});

    expect(page.nextCursor).toBeNull();
    expect(page.items).toMatchObject([
      {
        orderId,
        orderNumber: 'D-g',
        status: 'END',
        toAddress: 'Zaisan, 11th khoroo',
        receiverName: 'Saraa',
        driverName: 'D Bat',
        buyerFee: 10_000,
      },
    ]);
    await expect(client.papa.list({ group: 'ended' })).resolves.toMatchObject({ items: [] });
    await expect(client.papa.list({ group: 'delivered' })).resolves.toMatchObject({
      items: [{ orderId }],
    });

    const now = Date.now();

    const report = await client.papa.report({
      from: new Date(now - 86_400_000).toISOString(),
      to: new Date(now + 86_400_000).toISOString(),
    });

    expect(report.totals).toMatchObject({ delivered: 1, revenue: 20_000, buyerFees: 10_000 });
  });
});
