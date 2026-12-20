import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, describe, expect, it, vi } from 'vite-plus/test';
import { POS_STOCK_JOB } from '#/core.ts';
import { startApp } from '#/test/app.ts';
import { clientAs } from '#/test/client.ts';
import { coreStockDoc, setStockDown, setStockSlow, stockSent } from '#/test/fake-stock.ts';
import { deliverJobs } from '#/test/jobs.ts';
import { line, order, setUp as setUpWith, unpaid } from './stockSetup.ts';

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

/** A till checking and keeping its stock in core, which holds 5 tea. */
const till = (orgId: string) => setUpWith(app, orgId, { checkRemainder: true });

const shortfalls = (orgId: string, posId: string) =>
  clientAs(orgId).posStockShortfalls.list({ posId });

describe('a till while core’s stock is out of reach', () => {
  it('closes the order, sends its goods once core is back, and shows the POS what went below zero', async () => {
    const orgId = 'org-offline1';
    const { tea, posId, push, take, teaLeft } = await till(orgId);

    setStockDown(orgId, true);
    await push(unpaid('a', [line(tea.id, 7)]));
    await expect(take('a')).resolves.toEqual({ short: [] });

    const [paid] = await push(order('a', [line(tea.id, 7)]));

    expect(teaLeft()).toBe(5);

    setStockDown(orgId, false);
    await deliverJobs(app, orgId, POS_STOCK_JOB);

    expect(coreStockDoc(orgId, 'pos_order', paid?.id ?? '')?.lines).toEqual([
      expect.objectContaining({ productId: tea.id, count: -7 }),
    ]);
    expect(stockSent(orgId).at(-1)).toMatchObject({ result: 'applied' });
    expect(stockSent(orgId).at(-1)).not.toHaveProperty('requireStock', true);
    expect(teaLeft()).toBe(-2);

    const [shortfall] = await shortfalls(orgId, posId);

    expect(await shortfalls(orgId, posId)).toEqual([
      expect.objectContaining({ productId: tea.id, name: tea.id, short: 2, orderNumber: 'N-a' }),
    ]);

    // A manager counts the shelf and dismisses it; sending the order again doesn't bring it back.
    await clientAs(orgId).posStockShortfalls.dismiss({ id: shortfall?.id ?? '' });
    await deliverJobs(app, orgId, POS_STOCK_JOB);
    await expect(shortfalls(orgId, posId)).resolves.toEqual([]);
    expect(teaLeft()).toBe(-2);
  });

  it('treats a core slower than the till waits as out of reach', async () => {
    const orgId = 'org-offline2';
    const { tea, posId, push, take, teaLeft } = await till(orgId);

    await push(unpaid('a', [line(tea.id, 6)]));
    setStockSlow(orgId, 5_000);

    const started = Date.now();

    await expect(take('a')).resolves.toEqual({ short: [] });
    expect(Date.now() - started).toBeLessThan(4_000);

    setStockSlow(orgId, 0);
    await deliverJobs(app, orgId, POS_STOCK_JOB);
    expect(teaLeft()).toBe(-1);
    await expect(shortfalls(orgId, posId)).resolves.toEqual([
      expect.objectContaining({ productId: tea.id, short: 1 }),
    ]);
  });

  it('still refuses what core says the place lacks when core answers', async () => {
    const orgId = 'org-offline3';
    const { tea, posId, push, take, teaLeft } = await till(orgId);

    await push(unpaid('a', [line(tea.id, 6)]));
    await expect(take('a')).resolves.toEqual({ short: [{ productId: tea.id, remainder: 5 }] });
    expect(teaLeft()).toBe(5);
    await expect(shortfalls(orgId, posId)).resolves.toEqual([]);
  });

  it('shows what a sale the hub closed offline left below zero once it pushes it', async () => {
    const orgId = 'org-offline4';
    const { tea, posId, push, teaLeft } = await till(orgId);

    await push(order('a', [line(tea.id, 8)]));

    expect(teaLeft()).toBe(-3);
    await expect(shortfalls(orgId, posId)).resolves.toEqual([
      expect.objectContaining({ productId: tea.id, short: 3, orderNumber: 'N-a' }),
    ]);
  });
});
