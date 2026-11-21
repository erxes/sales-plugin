import { afterEach, describe, expect, it } from 'vite-plus/test';
import { config } from '#/config.ts';
import { clientAs } from '#/test/client.ts';
import { addProduct } from '#/test/fake-core.ts';

type Client = ReturnType<typeof clientAs>;

type PlanFields = Parameters<Client['pricing']['create']>[0];

const zone = config.timeZone;

afterEach(() => {
  config.timeZone = zone;
});

const scheduled = async (org: string, fields: Partial<PlanFields>) => {
  const owner = clientAs(org);
  const product = await addProduct(org, { name: 'Beer', price: 1_000 });

  await owner.pricing.create({
    name: 'Happy hour',
    type: 'subtraction',
    value: 100,
    productIds: [product.id],
    ...fields,
  });

  /** The discount at checkout `date`, with the order started at `orderCreatedAt`. */
  return async (date: string, orderCreatedAt?: string) => {
    const [result] = await owner.pricing.check({
      date: new Date(date),
      ...(orderCreatedAt && { orderCreatedAt: new Date(orderCreatedAt) }),
      items: [{ itemId: 'a', productId: product.id, quantity: 1, price: 1_000 }],
    });

    return result;
  };
};

describe('pricing schedules', () => {
  it('runs a Friday window past midnight into Saturday', async () => {
    // 2026-11-20 is a Friday.
    const at = await scheduled('org-ps1', {
      activeWindows: [{ type: 'weekly', weekDays: [5], startTime: '22:00', endTime: '02:00' }],
    });

    expect(await at('2026-11-20T23:00:00Z')).toMatchObject({ value: 100 });

    const night = await at('2026-11-21T01:00:00Z');

    expect(night).toMatchObject({ value: 100 });
    expect(night?.reasons[0]).toMatchObject({
      matchedMoment: 'checkout',
      window: { type: 'weekly', startTime: '22:00' },
    });
    expect(await at('2026-11-21T02:00:00Z')).toMatchObject({ value: 0 });
    expect(await at('2026-11-21T23:00:00Z')).toMatchObject({ value: 0 });
  });

  it('wraps a yearly window over the new year and skips closed dates', async () => {
    const at = await scheduled('org-ps2', {
      activeWindows: [
        {
          type: 'yearly',
          fromMonthDay: '12-20',
          toMonthDay: '01-10',
          startTime: '00:00',
          endTime: '24:00',
        },
      ],
      closedDates: ['2027-01-01'],
    });

    expect(await at('2026-12-25T12:00:00Z')).toMatchObject({ value: 100 });
    expect(await at('2027-01-05T12:00:00Z')).toMatchObject({ value: 100 });
    expect(await at('2027-01-01T12:00:00Z')).toMatchObject({ value: 0 });
    expect(await at('2026-06-01T12:00:00Z')).toMatchObject({ value: 0 });
  });

  it('reads the order start when the plan says so', async () => {
    const at = await scheduled('org-ps3', {
      activeWindows: [{ type: 'daily', startTime: '09:00', endTime: '12:00' }],
      scheduleMoment: 'orderCreated',
    });

    expect(await at('2026-11-20T13:00:00Z', '2026-11-20T11:30:00Z')).toMatchObject({
      value: 100,
      reasons: [expect.objectContaining({ matchedMoment: 'orderCreated' })],
    });
    expect(await at('2026-11-20T10:00:00Z', '2026-11-20T08:00:00Z')).toMatchObject({ value: 0 });
  });

  it("reads windows on the organisation's clock", async () => {
    const at = await scheduled('org-ps4', {
      activeWindows: [{ type: 'monthly', monthDays: [20], startTime: '09:00', endTime: '10:00' }],
    });

    config.timeZone = 'Asia/Ulaanbaatar';

    // 01:30 UTC is 09:30 in Ulaanbaatar.
    expect(await at('2026-11-20T01:30:00Z')).toMatchObject({ value: 100 });
    expect(await at('2026-11-20T09:30:00Z')).toMatchObject({ value: 0 });
  });

  it('checks a schedule being edited at wall-clock times', async () => {
    const owner = clientAs('org-ps5');
    const window = { type: 'daily' as const, startTime: '18:00', endTime: '02:00' };

    expect(
      await owner.pricing.scheduleCheck({
        activeWindows: [window],
        checkoutAt: '2026-11-20T01:00',
      }),
    ).toEqual({ active: true, matchedMoment: 'checkout', window, timeZone: 'UTC' });

    expect(
      await owner.pricing.scheduleCheck({
        activeWindows: [window],
        closedDates: ['2026-11-19'],
        checkoutAt: '2026-11-20T01:00',
      }),
    ).toMatchObject({ active: false, window: null });

    await expect(
      owner.pricing.scheduleCheck({ activeWindows: [window], checkoutAt: '2026-02-30T01:00' }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('refuses a priority on a scheduled plan', async () => {
    await expect(
      clientAs('org-ps6').pricing.create({
        name: 'Base',
        priority: 'posBase',
        activeWindows: [{ type: 'daily', startTime: '09:00', endTime: '10:00' }],
      }),
    ).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});
