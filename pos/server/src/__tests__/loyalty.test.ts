import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vite-plus/test';
import { db, sqlite } from '#/db/client.ts';
import { runMigrations } from '#/db/migrate.ts';
import { poses } from '#/db/schema.ts';
import { answer, startSalesApi } from './salesApi.ts';
import { ACCOUNT, COUPON, earnPreviews } from './salesApiOffers.ts';
import { till } from './till.ts';

const server = startSalesApi();

// Bold buys two lattes (1,700,000), which the coupon covers, and a tea (400,000).
const sale = {
  type: 'eat' as const,
  buyerType: 'customer' as const,
  buyerId: 'cust-1',
  items: [
    { productId: 'p1', quantity: 2 },
    { productId: 'p2', quantity: 1 },
  ],
};

beforeAll(async () => {
  await runMigrations();
});

beforeEach(async () => {
  answer.status = 200;
  earnPreviews.length = 0;
  await db.delete(poses);
});

afterAll(() => {
  server.close();
  sqlite.close();
});

describe('loyalty', () => {
  it('reads the buyer’s points from the sales API', async () => {
    const api = await till();

    expect(await api.loyalty.points({ ownerType: 'customer', ownerId: 'cust-1' })).toEqual({
      balances: [{ ...ACCOUNT.balances[0], expiringAt: new Date('2026-12-01T00:00:00.000Z') }],
    });
    expect(await api.loyalty.points({ ownerType: 'customer', ownerId: 'cust-2' })).toEqual({
      balances: [],
    });
  });

  it('asks what the cart earns at the prices saving would give it', async () => {
    const api = await till({ acceptCoupons: true });
    const earn = await api.loyalty.earnPreview({ ...sale, couponCode: COUPON.code });

    expect(earn).toMatchObject({ programName: 'Points', points: 193, error: null });
    expect(earnPreviews).toMatchObject([
      {
        ownerId: 'cust-1',
        totalAmount: 1_930_000,
        lines: [
          { productId: 'p1', discount: 170_000 },
          { productId: 'p2', discount: 0 },
        ],
      },
    ]);
  });

  it('asks nothing without a buyer', async () => {
    const api = await till();

    expect(await api.loyalty.earnPreview({ ...sale, buyerId: null })).toBeNull();
    expect(earnPreviews).toEqual([]);
  });
});
