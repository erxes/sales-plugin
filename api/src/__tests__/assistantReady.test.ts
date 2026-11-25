import { randomUUID } from 'node:crypto';
import { PERMISSIONS_EXTENSION, READS_EXTENSION } from '@erxes/core-contract';
import type * as Sdk from '@erxes/plugin-sdk';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { createApp } from '#/server.ts';

vi.mock('@erxes/plugin-sdk', async (importOriginal) => {
  const sdk = await importOriginal<typeof Sdk>();

  return {
    ...sdk,
    verifyPluginSession: async (token: string) => {
      const [kind, orgId, ...permissions] = token.split(':');

      if (kind !== 'member' || !orgId) throw new Error('invalid session');

      const { memberOf } = await import('#/test/client.ts');

      return memberOf(orgId, permissions);
    },
  };
});

const Operation = z.object({
  operationId: z.string(),
  summary: z.string().optional(),
  [READS_EXTENSION]: z.literal(true).optional(),
  [PERMISSIONS_EXTENSION]: z.array(z.string()).optional(),
});

const MemberDoc = z.object({
  paths: z.record(z.string(), z.object({ post: Operation.optional(), get: Operation.optional() })),
});

let base = '';
let server: ReturnType<ReturnType<typeof createApp>['listen']>;

beforeAll(async () => {
  await new Promise<void>((resolve) => {
    server = createApp().listen(0, '127.0.0.1', () => resolve());
  });

  const address = server.address();

  if (!address || typeof address === 'string') throw new Error('not listening on a port');

  base = `http://127.0.0.1:${address.port}`;
});

afterAll(() => {
  server.close();
});

const operations = async () => {
  const doc = MemberDoc.parse(await (await fetch(`${base}/api/openapi/member.json`)).json());

  return Object.values(doc.paths).flatMap((item) => [item.post, item.get].filter((op) => !!op));
};

const operation = async (id: string) => (await operations()).find((op) => op.operationId === id);

describe('the assistant calls the member routes', () => {
  it('sums POS orders for a period sent as JSON date-times', async () => {
    const view = permission('pos_order.view');

    const response = await fetch(`${base}/api/v1/posOrders/summary`, {
      method: 'POST',
      headers: {
        authorization: `Bearer member:org-${randomUUID()}:${view}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({
        paidFrom: '2026-10-01T00:00:00+08:00',
        paidTo: '2026-11-01T00:00:00+08:00',
      }),
    });

    expect(response.status).toBe(200);
    expect(await response.json()).toMatchObject({ count: 0, totalAmount: 0, paidAmounts: [] });
  });

  it('runs a summary as a read and a board change as a write, each with its permission', async () => {
    expect(await operation('posOrders.summary')).toMatchObject({
      [READS_EXTENSION]: true,
      [PERMISSIONS_EXTENSION]: [permission('pos_order.view')],
    });

    const create = await operation('boards.create');

    expect(create?.[READS_EXTENSION]).toBeUndefined();
    expect(create?.[PERMISSIONS_EXTENSION]).toEqual([permission('board.manage')]);
  });

  it('says what every route does', async () => {
    const unsaid = (await operations())
      .filter((op) => !op.summary?.trim())
      .map((op) => op.operationId);

    expect(unsaid).toEqual([]);
  });
});
