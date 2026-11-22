import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { dealOf, noLoyalty, noVouchers } from '~/test/deal.ts';
import { click, render, typeInto } from '~/test/render.ts';
import { DealLines } from '@/deals/record/DealLines.tsx';

/** `dealLines.products`' body in oRPC's RPC format. */
const ProductsBody = z.object({
  json: z.object({ search: z.string().optional(), categoryId: z.string().optional() }),
});

/** `dealLines.add`'s body in oRPC's RPC format. */
const AddBody = z.object({
  json: z.object({
    dealId: z.string(),
    lines: z.array(z.object({ productId: z.string(), quantity: z.number() })),
  }),
});

const product = (id: string, name: string, code: string, categoryId: string | null) => ({
  id,
  kind: 'goods',
  name,
  code,
  unit: 'pcs',
  price: 120_000,
  listPrice: null,
  currency: 'MNT',
  categoryId,
});

/** What the deal's pipeline sells. */
const CATALOG = [
  product('green', 'Green tea', 'T-1', 'tea'),
  product('black', 'Black tea', 'T-2', 'tea'),
  product('cola', 'Cola', 'C-1', null),
];

/** Core's product categories. */
const CATEGORIES = {
  data: [{ id: 'tea', name: 'Tea', parentId: null, createdAt: '2026-01-01T00:00:00.000Z' }],
};

let searched: (string | undefined)[] = [];
let categories: (string | undefined)[] = [];
let added: z.infer<typeof AddBody>['json'][] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

const bodyOf = async (init?: RequestInit): Promise<unknown> =>
  JSON.parse(await new Response(init?.body).text());

const answers: Record<string, unknown> = {
  '/rpc/me': {
    userId: 'user-1',
    permissions: ['sales.deal.view', 'sales.deal.manage'],
    canChange: true,
  },
  '/rpc/pipelines/get': { id: 'pipe-1', name: 'Sales', paymentTypes: [], stages: [] },
  '/rpc/coupons/ofDeal': null,
  '/rpc/vouchers/ofDeal': noVouchers,
  '/rpc/loyaltyPoints/ofDeal': noLoyalty,
};

beforeEach(() => {
  searched = [];
  categories = [];
  added = [];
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

      if (path.endsWith('/core/v1/product-categories')) return Response.json(CATEGORIES);

      if (path === '/rpc/dealLines/products') {
        const { search, categoryId } = ProductsBody.parse(await bodyOf(init)).json;

        const items = CATALOG.filter(
          (each) =>
            (!search || each.name.toLowerCase().includes(search)) &&
            (!categoryId || each.categoryId === categoryId),
        );

        searched.push(search);
        categories.push(categoryId);

        return Response.json({ json: { items, nextCursor: null, totalCount: items.length } });
      }

      if (path === '/rpc/dealLines/add') {
        added.push(AddBody.parse(await bodyOf(init)).json);

        return Response.json({ json: [] });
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

/** The products a list in the chooser shows, by name. */
const namesIn = (label: string) =>
  [
    ...document.querySelectorAll(
      `section[aria-label="${label}"] [cmdk-item], section[aria-label="${label}"] li`,
    ),
  ].map((each) => each.textContent?.match(/(Green tea|Black tea|Cola)/)?.[0]);

const item = (name: string) =>
  [...document.querySelectorAll('[cmdk-item]')].find((each) => each.textContent?.includes(name));

/** An option in the category picker's list. */
const categoryOption = (name: string) =>
  [...document.querySelectorAll('[aria-label="Category"] [cmdk-item]')].find(
    (each) => each.textContent === name,
  );

/** Renders the tab and opens the chooser on its three products. */
const openChooser = async () => {
  await render(<DealLines deal={dealOf()} disabled={false} />);
  await vi.waitFor(() => expect(button('Add many')).toBeDefined());
  await click(button('Add many'));
  await vi.waitFor(() => expect(namesIn('Found products')).toHaveLength(3));
};

describe('adding many products at once', () => {
  it('picks products, puts one back, and adds the rest as a line each', async () => {
    await openChooser();

    expect(document.body.textContent).toContain('3 results');

    await click(item('Green tea'));
    await click(item('Cola'));

    expect(namesIn('Found products')).toEqual(['Black tea']);
    expect(namesIn('Picked products')).toEqual(['Green tea', 'Cola']);

    await click(document.querySelector('button[aria-label="Remove Green tea"]'));

    expect(namesIn('Found products')).toEqual(['Green tea', 'Black tea']);
    expect(namesIn('Picked products')).toEqual(['Cola']);

    await click(button('Add 1 product'));

    await vi.waitFor(() =>
      expect(added).toEqual([{ dealId: 'deal-1', lines: [{ productId: 'cola', quantity: 1 }] }]),
    );
    // Added, the chooser closes.
    await vi.waitFor(() =>
      expect(document.querySelector('section[aria-label="Found products"]')).toBeNull(),
    );
  });

  it('searches as the member types', async () => {
    await openChooser();
    await typeInto(document.querySelector('input[cmdk-input]'), 'tea');

    await vi.waitFor(() => expect(namesIn('Found products')).toEqual(['Green tea', 'Black tea']));
    expect(searched.at(-1)).toBe('tea');
  });

  it('narrows the list to a category, and back to any', async () => {
    await openChooser();
    await click(button('Category: Any category'));
    await vi.waitFor(() => expect(categoryOption('Tea')).toBeDefined());
    await click(categoryOption('Tea'));

    await vi.waitFor(() => expect(namesIn('Found products')).toEqual(['Green tea', 'Black tea']));
    expect(categories.at(-1)).toBe('tea');

    await click(button('Category: Tea'));
    await vi.waitFor(() => expect(categoryOption('Any category')).toBeDefined());
    await click(categoryOption('Any category'));

    // Any category again shows the whole catalog.
    await vi.waitFor(() =>
      expect(namesIn('Found products')).toEqual(['Green tea', 'Black tea', 'Cola']),
    );
  });

  it('adds nothing until something is picked, nor on Cancel', async () => {
    await openChooser();

    expect(button('Add 0 products')?.disabled).toBe(true);

    await click(item('Black tea'));
    await click(button('Cancel'));

    await vi.waitFor(() =>
      expect(document.querySelector('section[aria-label="Found products"]')).toBeNull(),
    );
    expect(added).toEqual([]);
  });

  it('still adds one product from the search beside it', async () => {
    await render(<DealLines deal={dealOf()} disabled={false} />);
    await vi.waitFor(() => expect(button('Add product or service…P')).toBeDefined());
    await click(button('Add product or service…P'));
    await vi.waitFor(() => expect(item('Black tea')).toBeDefined());
    await click(item('Black tea'));

    await vi.waitFor(() =>
      expect(added).toEqual([{ dealId: 'deal-1', lines: [{ productId: 'black', quantity: 1 }] }]),
    );
  });
});
