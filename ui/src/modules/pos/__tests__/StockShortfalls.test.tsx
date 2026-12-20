import { StandardRPCJsonSerializer, StandardRPCSerializer } from '@orpc/client/standard';
import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { click, render } from '~/test/render.ts';
import { StockShortfalls } from '@/pos/orders/StockShortfalls.tsx';

const rpc = new StandardRPCSerializer(new StandardRPCJsonSerializer());

const DismissBody = z.object({ json: z.object({ id: z.string() }) });

/** Tea the till sold while erxes could not be reached, 2 short, on order N-7. */
const TEA = {
  id: 'shortfall-1',
  posId: 'pos-1',
  orderId: 'order-1',
  orderNumber: 'N-7',
  productId: 'tea',
  name: 'Tea',
  branchId: 'branch-1',
  departmentId: null,
  short: 2,
  createdAt: new Date('2026-12-20T02:00:00Z'),
  dismissedAt: null,
  dismissedBy: null,
};

let permissions: string[] = [];
let dismissed: string[] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  dismissed = [];
  setPluginRuntime({
    session: async () => ({
      token: 't',
      expiresAt: '2999-01-01T00:00:00Z',
      apiUrl: 'http://api.test',
    }),
    subscribe: () => () => undefined,
  });
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const path = new URL(hrefOf(input)).pathname;

      if (path === '/rpc/me') {
        return Response.json(rpc.serialize({ userId: 'user-1', permissions, canChange: true }));
      }

      if (path === '/rpc/posStockShortfalls/dismiss') {
        const { id } = DismissBody.parse(JSON.parse(await new Response(init?.body).text())).json;

        dismissed.push(id);

        return Response.json(rpc.serialize({ ...TEA, dismissedAt: new Date() }));
      }

      if (path === '/rpc/posStockShortfalls/list') {
        return Response.json(rpc.serialize(dismissed.includes(TEA.id) ? [] : [TEA]));
      }

      return Response.json(rpc.serialize(null));
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const dismissButton = () =>
  [...document.querySelectorAll('button')].find((each) => each.textContent === 'Dismiss');

describe('StockShortfalls', () => {
  it('shows a POS manager what went below zero until they dismiss it', async () => {
    permissions = ['sales.pos.view', 'sales.pos.manage'];

    const page = await render(<StockShortfalls posId="pos-1" />);

    await vi.waitFor(() => expect(page.textContent).toContain('Tea: 2 short, order N-7'));
    expect(page.textContent).toContain('Stock below zero');

    await click(dismissButton());

    await vi.waitFor(() => expect(page.textContent).not.toContain('Tea: 2 short'));
    expect(dismissed).toEqual(['shortfall-1']);
  });

  it('shows it without Dismiss to a member who only sees the POS', async () => {
    permissions = ['sales.pos.view'];

    const page = await render(<StockShortfalls posId="pos-1" />);

    await vi.waitFor(() => expect(page.textContent).toContain('Tea: 2 short, order N-7'));
    expect(dismissButton()).toBeUndefined();
  });
});
