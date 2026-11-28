import { afterAll, describe, expect, it } from 'vite-plus/test';
import { startApp } from '#/test/app.ts';
import { papaControl } from '#/test/fake-papa.ts';
import { papaSetUp } from './papaSetUp.ts';

// What a member does to a delivery Papa holds: cancel after a driver took it, close it, pay
// Papa's fee, and see and accept the driver's photo.

const app = await startApp();

afterAll(app.close);

type SetUp = Awaited<ReturnType<typeof papaSetUp>>;

/** A priced order, sent to Papa, and a way to move its Papa order on. */
const sendOne = async (setUp: SetUp, id: string) => {
  const [order] = await setUp.push(setUp.delivery(id));
  const orderId = order?.id ?? '';

  await setUp.quoted(orderId);

  const sent = await setUp.client.papa.send({ orderId });
  const papaOrderId = sent.papaOrderId ?? '';

  /** Papa moves the order on, and erxes reads it again. */
  const moveTo = async (status: string) => {
    await papaControl.move(papaOrderId, status);

    return setUp.client.papa.refresh({ orderId });
  };

  return { client: setUp.client, orderId, moveTo };
};

/** The organisation set up for Papa, with one order sent. */
const sentOrder = async (orgId: string, id: string) => sendOne(await papaSetUp(app, orgId), id);

describe('papa actions', () => {
  it('cancels a delivery a driver accepted, and not one under way', async () => {
    const setUp = await papaSetUp(app, 'org-pa8');
    const { client, orderId, moveTo } = await sendOne(setUp, 'h');

    await expect(moveTo('CREATING_SHIPPING')).resolves.toMatchObject({
      status: 'CREATING_SHIPPING',
    });
    await expect(
      client.papa.cancel({ orderId, reason: '  The buyer changed their mind  ' }),
    ).resolves.toMatchObject({
      status: 'USER_CANCELLED',
      cancelReason: 'The buyer changed their mind',
    });

    const started = await sendOne(setUp, 'i');

    await started.moveTo('START');
    await expect(started.client.papa.cancel({ orderId: started.orderId })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: "A START delivery can't be cancelled",
    });
  });

  it('closes a started delivery itself, then takes the fee as paid outside Papa', async () => {
    const { client, orderId, moveTo } = await sentOrder('org-pa9', 'j');

    await expect(client.papa.markDelivered({ orderId })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Only a started delivery can be marked delivered',
    });
    await expect(client.papa.pay({ orderId, method: 'outside' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'Only a delivered order can be paid',
    });

    await moveTo('START');

    await expect(client.papa.markDelivered({ orderId })).resolves.toMatchObject({
      status: 'END',
      isPaid: false,
    });
    await expect(client.papa.pay({ orderId, method: 'outside' })).resolves.toMatchObject({
      status: 'COMPLETED',
      isPaid: true,
    });
    await expect(client.papa.pay({ orderId, method: 'wallet' })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'This delivery is paid already',
    });
  });

  it('pays from the wallet, and says to top it up when the wallet is too low', async () => {
    const { client, orderId, moveTo } = await sentOrder('org-pa10', 'k');

    await moveTo('END');
    await client.papa.saveAccount({ environment: 'test', clientId: 'low-wallet' });

    const low = client.papa.pay({ orderId, method: 'wallet' });

    await expect(low).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(low).rejects.toThrow(
      /үлдэгдэл.*The Papa wallet is too low: top it up in the Papa Business app/,
    );

    await client.papa.saveAccount({ environment: 'test', clientId: 'client-1' });

    await expect(client.papa.pay({ orderId, method: 'wallet' })).resolves.toMatchObject({
      status: 'COMPLETED',
      isPaid: true,
    });
  });

  it("shows the driver's photo once there is one, and accepting it ends the delivery", async () => {
    const { client, orderId, moveTo } = await sentOrder('org-pa11', 'l');

    await expect(client.papa.photo({ orderId })).resolves.toBeNull();
    await expect(client.papa.approvePhoto({ orderId })).rejects.toMatchObject({
      code: 'BAD_REQUEST',
      message: 'The driver has sent no photo yet',
    });

    const started = await moveTo('START');

    expect(started.shippingId).toBeTruthy();
    await expect(client.papa.photo({ orderId })).resolves.toEqual({
      id: `photo-${started.papaOrderId ?? ''}`,
      image: 'https://papa.test/photo.jpg',
      receiverName: 'Saraa',
      receiverPhone: '99112233',
      description: 'Left at the door',
    });
    await expect(client.papa.approvePhoto({ orderId })).resolves.toMatchObject({ status: 'END' });
  });

  it('shows the wallet in the smallest unit, with what a new fee can use', async () => {
    const { client } = await papaSetUp(app, 'org-pa12');

    // ₮100,000 with ₮1,000 held for deliveries under way.
    await expect(client.papa.wallet()).resolves.toEqual({
      code: 'W-1',
      balance: 10_000_000,
      hold: 100_000,
      available: 9_900_000,
      allowNegative: false,
    });
  });
});
