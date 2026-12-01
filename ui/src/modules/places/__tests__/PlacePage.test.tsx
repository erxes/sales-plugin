import { setPluginRuntime } from 'erxes-ui';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { act } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { PlaceRule, StagePlaces } from '~/lib/types.ts';
import { now } from '~/test/deal.ts';
import { click, render, tab } from '~/test/render.ts';
import { PlacePage } from '@/places/PlacePage.tsx';

/** A rule that sends every product to `branchId`. */
const ruleTo = (branchId: string): PlaceRule => ({
  categoryIds: [],
  tagIds: [],
  viewIds: [],
  excludeCategoryIds: [],
  excludeTagIds: [],
  excludeProductIds: [],
  branchId,
  departmentId: null,
  moreThanQuantity: null,
  lessThanQuantity: null,
  moreThanPrice: null,
  lessThanPrice: null,
  packages: null,
});

/** The Cooking stage sends lines to the kitchen, then (winning) to the bar. */
const config: StagePlaces = {
  id: 'places-1',
  stageId: 'stage-2',
  stageName: 'Cooking',
  pipelineId: 'pipe-1',
  packageField: null,
  split: null,
  places: [ruleTo('kitchen'), ruleTo('bar')],
  print: null,
  createdBy: 'user-1',
  createdAt: now,
  updatedAt: now,
};

const cola = {
  id: 'cola',
  kind: 'goods',
  status: 'active',
  name: 'Cola',
  code: null,
  categoryId: null,
  unit: 'pcs',
  price: 2_000,
  currency: 'MNT',
  tagIds: [],
};

const answers: Record<string, unknown> = {
  '/rpc/me': {
    userId: 'user-1',
    permissions: ['sales.pipeline.manage', 'sales.deal.view'],
    canChange: true,
  },
  '/rpc/places/list': [config],
  '/rpc/teams/list': [
    { id: 'kitchen', name: 'Kitchen', kind: 'branch', parentId: null },
    { id: 'bar', name: 'Bar', kind: 'branch', parentId: null },
  ],
  '/rpc/boards/list': [
    { id: 'board-1', name: 'Food', pipelines: [{ id: 'pipe-1', name: 'Orders' }] },
  ],
  '/rpc/stages/list': [
    { id: 'stage-1', name: 'New' },
    { id: 'stage-2', name: 'Cooking' },
  ],
  '/rpc/places/preview': [
    {
      line: 0,
      productId: 'cola',
      name: 'Cola',
      quantity: 3,
      part: null,
      unitPrice: 2_000,
      currency: 'MNT',
      rule: 1,
      branchId: 'bar',
      departmentId: null,
    },
  ],
};

/** `places.save` and `places.preview` bodies in oRPC's RPC format: the fields this test reads. */
const Body = z.object({
  json: z.object({
    places: z.array(z.object({ branchId: z.string().nullable() })),
    lines: z.array(z.object({ productId: z.string() })).optional(),
  }),
});

let saved: z.infer<typeof Body>['json'][] = [];
let tried: z.infer<typeof Body>['json'][] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

const noMorePages = {
  hasNextPage: false,
  hasPreviousPage: false,
  startCursor: null,
  endCursor: null,
};

beforeEach(() => {
  saved = [];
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
      const body = async () => Body.parse(JSON.parse(await new Response(init?.body).text())).json;

      if (path === '/core/v1/organization') return Response.json({ currency: 'MNT' });

      if (path === '/core/v1/products')
        return Response.json({ data: [cola], pageInfo: noMorePages });

      if (path === '/core/v1/products/lookup') return Response.json({ data: [cola] });

      if (path === '/rpc/places/save') saved.push(await body());

      if (path === '/rpc/places/preview') tried.push(await body());

      return Response.json({ json: path in answers ? answers[path] : [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const page = () =>
  render(
    <MemoryRouter initialEntries={['/places-1']}>
      <NuqsTestingAdapter>
        <Routes>
          <Route path="/:id" element={<PlacePage />} />
        </Routes>
      </NuqsTestingAdapter>
    </MemoryRouter>,
  );

const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)));

const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (each) => each.textContent === name || each.getAttribute('aria-label') === name,
  );

/** The open list's option that reads `text`. */
const option = (text: string) =>
  [...document.querySelectorAll('[role="option"]')].find((each) =>
    each.textContent?.includes(text),
  );

/** The folded card of rule `n`: its trigger's text. */
const ruleLine = (n: number) =>
  [...document.querySelectorAll('button')].find((each) =>
    each.textContent?.startsWith(`Rule ${String(n)}`),
  )?.textContent;

describe("a stage's product places", () => {
  it('folds each rule to what it takes and where it goes, and saves them in a new order', async () => {
    await page();
    await settle();
    await click(tab('Places'));

    expect(ruleLine(1)).toContain('Every product → Kitchen');
    expect(ruleLine(2)).toContain('Every product → Bar');

    await click(button('Move Rule 1 down'));

    expect(ruleLine(1)).toContain('→ Bar');

    await click(button('Save'));
    await settle();

    expect(saved).toMatchObject([{ places: [{ branchId: 'bar' }, { branchId: 'kitchen' }] }]);
  });

  it('opens a rule that names no place on Save, says why, and saves nothing', async () => {
    await page();
    await settle();
    await click(tab('Places'));
    await click(button('Add rule'));
    await click(button('Save'));
    await settle();

    expect(document.body.textContent).toContain('Pick a branch or a department');
    expect(tab('Places')?.textContent).toContain('Needs a fix');
    expect(saved).toEqual([]);
  });

  it('tries the rules as they are being edited and says which rule placed each line', async () => {
    await page();
    await settle();
    await click(tab('Try it'));
    await click(
      [...document.querySelectorAll('button')].find((each) =>
        each.textContent?.startsWith('Product: '),
      ),
    );
    await vi.waitFor(() => expect(option('Cola')).toBeDefined());
    await click(option('Cola'));
    await click(button('Try'));
    await settle();

    expect(tried).toMatchObject([
      { places: [{ branchId: 'kitchen' }, { branchId: 'bar' }], lines: [{ productId: 'cola' }] },
    ]);

    const result = document.querySelector('[aria-label="Where the lines go"]')?.textContent;

    expect(result).toContain('Bar');
    expect(result).toContain('Rule 2');
  });
});
