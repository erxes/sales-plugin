import { setPluginRuntime } from 'erxes-ui';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { click, render, tab } from '~/test/render.ts';
import { PlanPage } from '@/pricing/PlanPage.tsx';

/** `pricing.preview`'s body in oRPC's RPC format: the fields this test reads. */
const PreviewBody = z.object({
  json: z.object({
    plan: z.object({ name: z.string(), customerTagIds: z.array(z.string()) }),
    where: z.object({ kind: z.string(), posId: z.string().optional() }),
    items: z.array(z.unknown()),
  }),
});

let tried: z.infer<typeof PreviewBody>['json'][] = [];

const answers: Record<string, unknown> = {
  '/rpc/me': {
    userId: 'user-1',
    permissions: ['sales.pricing.view', 'sales.pricing.manage', 'sales.pos.view'],
    canChange: true,
  },
  '/rpc/pos/list': [{ id: 'pos-1', name: 'Bar' }],
  '/rpc/pricing/reach': { pos: [{ id: 'pos-1', name: 'Bar' }] },
  '/rpc/pricing/preview': {
    active: true,
    blocks: ['buyer'],
    at: '2026-11-22T00:00:00.000Z',
    timeZone: 'UTC',
    window: null,
    lines: [],
  },
};

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  tried = [];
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

      if (path === '/rpc/pricing/preview') {
        tried.push(PreviewBody.parse(JSON.parse(await new Response(init?.body).text())).json);
      }

      return Response.json({ json: path in answers ? answers[path] : [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const button = (text: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent === text);

const menuItem = (text: string) =>
  [...document.querySelectorAll('[role="menuitem"]')].find((each) => each.textContent === text);

/** The plan page at `url`, once its cards are drawn. */
const openPlan = async (url: string) => {
  await render(
    <MemoryRouter initialEntries={[url]}>
      <NuqsTestingAdapter>
        <Routes>
          <Route path="/sales/settings/pricing/:id" element={<PlanPage />} />
        </Routes>
      </NuqsTestingAdapter>
    </MemoryRouter>,
  );
  await vi.waitFor(() => expect(button('Try')).toBeDefined());
};

/** The Who card's text. */
const who = () =>
  [...document.querySelectorAll('section')].find((each) =>
    each.querySelector('h2')?.textContent?.startsWith('Who'),
  )?.textContent;

describe('a pricing plan', () => {
  it('names who it is for one condition at a time, and takes one off again', async () => {
    await openPlan('/sales/settings/pricing/new');
    await click(tab('Who'));

    expect(who()).toContain('BuyerAnyone');

    await click(button('Add condition'));
    await vi.waitFor(() => expect(menuItem('Customers with tags')).toBeDefined());
    await click(menuItem('Customers with tags'));

    await vi.waitFor(() =>
      expect(
        document.querySelector('button[aria-label="Remove Customers with tags"]'),
      ).not.toBeNull(),
    );
    expect(who()).toContain('BuyerCustomers with tags');

    await click(document.querySelector('button[aria-label="Remove Customers with tags"]'));

    await vi.waitFor(() => expect(who()).toContain('BuyerAnyone'));
  });

  it('tries a sale at the POS it was added from, before it has a name, and says what keeps it out', async () => {
    await openPlan('/sales/settings/pricing/new?posId=pos-1');
    await click(tab('Try it'));
    await vi.waitFor(() => expect(button('Where: At Bar')).toBeDefined());

    await click(button('Try'));

    await vi.waitFor(() => expect(tried).toHaveLength(1));
    expect(tried[0]).toMatchObject({
      plan: { name: 'New plan', customerTagIds: [] },
      where: { kind: 'pos', posId: 'pos-1' },
      items: [],
    });
    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('It is not for this buyer.'),
    );
  });
});
