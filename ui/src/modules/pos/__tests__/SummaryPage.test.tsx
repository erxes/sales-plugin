import { setPluginRuntime } from 'erxes-ui';
import { NuqsAdapter } from 'nuqs/adapters/react-router/v7';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { render } from '~/test/render.ts';
import { SummaryPage } from '@/pos/reports/SummaryPage.tsx';

const Body = z.object({ json: z.record(z.string(), z.unknown()) });

let asked: Record<string, unknown>[] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

const REPLIES: Record<string, unknown> = {
  '/rpc/pos/get': { id: 'pos-1', name: 'Cafe' },
  '/rpc/teams/list': [],
  '/rpc/posOrders/summaryByPeriod': {
    types: { voucher: 'Gift voucher' },
    periods: [
      {
        period: '2026-11-10',
        count: 2,
        totalAmount: 1_300_000,
        cashAmount: 600_000,
        mobileAmount: 200_000,
        paidAmounts: { voucher: 500_000 },
      },
    ],
  },
  '/rpc/posOrders/summary': {
    count: 2,
    totalAmount: 1_300_000,
    cashAmount: 600_000,
    mobileAmount: 200_000,
    paidAmounts: [{ type: 'voucher', title: 'Gift voucher', amount: 500_000 }],
  },
};

beforeEach(() => {
  asked = [];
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
      const href = hrefOf(input);

      if (href.endsWith('/core/v1/organization')) {
        return Response.json({
          id: 'org-1',
          subdomain: 'cafe',
          name: 'Cafe LLC',
          country: null,
          currency: 'MNT',
          createdAt: '2026-01-01T00:00:00Z',
        });
      }

      const path = Object.keys(REPLIES).find((one) => href.endsWith(one));

      if (path === '/rpc/posOrders/summaryByPeriod') {
        asked.push(Body.parse(JSON.parse(await new Response(init?.body).text())).json);
      }

      return Response.json({ json: path ? REPLIES[path] : null });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

describe('SummaryPage', () => {
  it("sums the POS's paid orders per day, with a column per payment type", async () => {
    const page = await render(
      <MemoryRouter initialEntries={['/pos/pos-1/summary']}>
        <NuqsAdapter>
          <Routes>
            <Route path="pos/:posId/summary" element={<SummaryPage />} />
          </Routes>
        </NuqsAdapter>
      </MemoryRouter>,
    );

    await vi.waitFor(() => expect(page.textContent).toContain('Nov 10, 2026'));

    expect(asked).toContainEqual(expect.objectContaining({ posId: 'pos-1', period: 'day' }));
    expect(page.textContent).toContain('Cafe');
    expect(page.textContent).toContain('Gift voucher');
    // Amounts are in the smallest unit: 1,300,000 is MNT 13,000.00.
    expect(page.textContent).toContain('13,000.00');
    expect(page.textContent).toContain('5,000.00');
  });
});
