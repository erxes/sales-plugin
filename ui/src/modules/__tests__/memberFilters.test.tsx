import { useQuery } from '@tanstack/react-query';
import { setPluginRuntime } from 'erxes-ui';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { orpc } from '~/orpc.ts';
import { render } from '~/test/render.ts';
import { DealsFilter } from '@/deals/DealsFilter.tsx';
import { CoversPage } from '@/pos/covers/CoversPage.tsx';
import { OrdersPage } from '@/pos/orders/OrdersPage.tsx';
import { SummaryPage } from '@/pos/reports/SummaryPage.tsx';

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

/** Core's team: one member besides the one signed in. */
const TEAM = {
  data: [
    {
      id: 'u-bat',
      email: 'bat@shop.mn',
      fullName: 'Bat Dorj',
      username: null,
      avatarUrl: null,
      status: 'active',
    },
  ],
  pageInfo: { hasNextPage: false, hasPreviousPage: false, startCursor: null, endCursor: null },
};

const EMPTY_PAGE = { items: [], nextCursor: null, totalCount: 0 };

const NO_SALES = { count: 0, totalAmount: 0, cashAmount: 0, mobileAmount: 0, paidAmounts: [] };

/** What the sales API answers these pages: an empty POS and pipeline. */
const REPLIES: Record<string, unknown> = {
  '/rpc/me': { userId: 'u-me', permissions: ['sales.pos.view'], canChange: true },
  '/rpc/posStockShortfalls/list': [],
  '/rpc/pipelines/get': { id: 'pipe-1', name: 'Sales', stages: [], labels: [] },
  '/rpc/pos/get': { id: 'pos-1', name: 'Cafe' },
  '/rpc/posOrders/list': EMPTY_PAGE,
  '/rpc/posCovers/list': EMPTY_PAGE,
  '/rpc/posOrders/summary': NO_SALES,
  '/rpc/posOrders/summaryByPeriod': { types: {}, periods: [] },
};

beforeEach(() => {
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
    vi.fn(async (input: RequestInfo | URL) => {
      const href = hrefOf(input);

      if (href.includes('/core/v1/users')) return Response.json(TEAM);

      const path = Object.keys(REPLIES).find((one) => href.endsWith(one));

      return Response.json({ json: path ? REPLIES[path] : [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

/** The page at `url`, its filter bar holding one rule: `field` is the member Bat. */
const renderFiltered = (url: string, route: string, field: string, page: React.ReactNode) =>
  render(
    <MemoryRouter initialEntries={[url]}>
      <NuqsTestingAdapter
        searchParams={{
          advanced: JSON.stringify({
            match: 'all',
            rules: [{ path: field, op: 'eq', value: 'u-bat' }],
          }),
        }}
      >
        <Routes>
          <Route path={route} element={page} />
        </Routes>
      </NuqsTestingAdapter>
    </MemoryRouter>,
  );

const PipelineDeals = () => {
  const pipeline = useQuery(orpc.pipelines.get.queryOptions({ input: { id: 'pipe-1' } }));

  return pipeline.data ? <DealsFilter pipeline={pipeline.data} filters={{}} /> : null;
};

describe('filter bars with a member field', () => {
  it.each([
    ['deals', '/deals', 'deals', 'subject.assignedUserIds', PipelineDeals],
    ['POS orders', '/pos/pos-1/orders', 'pos/:posId/orders', 'subject.userId', OrdersPage],
    ['POS reports', '/pos/pos-1/summary', 'pos/:posId/summary', 'subject.userId', SummaryPage],
    ['cash-ups', '/pos/pos-1/covers', 'pos/:posId/covers', 'subject.userId', CoversPage],
  ])(
    'name the organisation’s member picked on %s',
    { timeout: 15_000 },
    async (_list, url, route, field, Page) => {
      const container = await renderFiltered(url, route, field, <Page />);
      await vi.waitFor(() => expect(container.textContent).toContain('Bat Dorj'), 10_000);
    },
  );
});
