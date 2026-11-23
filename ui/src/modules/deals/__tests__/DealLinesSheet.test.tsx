import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { DealLine } from '~/lib/types.ts';
import { dealOf, noLoyalty, noVouchers, now } from '~/test/deal.ts';
import { click, render, typeInto } from '~/test/render.ts';
import { DealLines } from '@/deals/record/DealLines.tsx';

/** `dealLines.update`'s body in oRPC's RPC format: the line's own discount, as sent. */
const UpdateBody = z.object({
  json: z.object({
    id: z.string(),
    line: z.object({ discountPercent: z.number(), manualDiscount: z.number() }),
  }),
});

/** Core's product behind the first line. */
const TEA = {
  id: 'green',
  kind: 'goods',
  status: 'active',
  name: 'Green tea',
  code: 'T-1',
  barcode: null,
  categoryId: null,
  description: null,
  unit: 'pcs',
  price: 120_000,
  currency: 'MNT',
  imageIds: [],
  weightGrams: null,
  lengthMm: null,
  widthMm: null,
  heightMm: null,
  parentId: null,
  variantOptions: {},
  plugins: [],
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  archivedAt: null,
  customFields: {},
  tagIds: [],
};

const lineOf = (fields: Partial<DealLine>): DealLine => ({
  id: 'line-1',
  dealId: 'deal-1',
  productId: null,
  name: 'Delivery',
  unit: null,
  currency: 'MNT',
  quantity: 1,
  unitPrice: 100_000,
  discountPercent: 0,
  manualDiscount: 0,
  pricingDiscount: 0,
  couponDiscount: 0,
  voucherDiscount: 0,
  discount: 0,
  taxPercent: 0,
  tax: 0,
  vatApplied: false,
  amount: 100_000,
  baseAmount: fields.amount ?? 100_000,
  used: true,
  bonus: false,
  assignedUserId: null,
  branchId: null,
  departmentId: null,
  startDate: null,
  endDate: null,
  order: 0,
  createdAt: now,
  updatedAt: now,
  ...fields,
});

/** Two cups of tea at 1,200 with 10% off, and a delivery typed in by hand. */
const deal = dealOf({
  totalAmount: 316_000,
  lines: [
    lineOf({
      id: 'line-1',
      productId: 'green',
      name: 'Green tea',
      unit: 'pcs',
      quantity: 2,
      unitPrice: 120_000,
      discountPercent: 10,
      manualDiscount: 24_000,
      discount: 24_000,
      amount: 216_000,
    }),
    lineOf({ id: 'line-2', order: 1 }),
  ],
});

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

let updates: z.infer<typeof UpdateBody>['json'][] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  updates = [];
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

      if (path.endsWith('/products/lookup')) return Response.json({ data: [TEA] });

      if (path === '/rpc/dealLines/update') {
        updates.push(UpdateBody.parse(JSON.parse(await new Response(init?.body).text())).json);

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

const sheet = () => document.querySelector('[role="dialog"]');

/** The sheet's column headers, left to right. */
const headers = () =>
  [...(sheet()?.querySelectorAll('thead th') ?? [])]
    .map((each) => each.textContent?.trim())
    .filter(Boolean);

/** A row of the sheet's table, by the line's name, as its cells read. */
const row = (name: string) =>
  [...(sheet()?.querySelectorAll('tbody tr') ?? [])]
    .find((each) => each.textContent?.includes(name))
    ?.textContent?.replaceAll(/\s+/g, ' ');

const openSheet = async () => {
  await render(<DealLines deal={deal} disabled={false} />);
  await vi.waitFor(() => expect(button('All columns')).toBeDefined());
  await click(button('All columns'));
  await vi.waitFor(() => expect(sheet()).not.toBeNull());
};

describe("a deal's lines with every column", () => {
  it('opens over the whole screen with the old sheet’s columns', async () => {
    await openSheet();

    expect(sheet()?.textContent).toContain('Fleet service');
    expect(headers()).toEqual([
      'Type',
      'Products & services',
      'Unit',
      'Used',
      'Quantity',
      'Unit price',
      'Discount %',
      'Discount',
      'Pricing plan',
      'Coupon',
      'Vouchers',
      'Total discount',
      'Amount',
      'Tax %',
      'Tax',
      'Currency',
      'VAT out',
      'Assignee',
      'Branch',
      'Department',
      'Start date',
      'End date',
    ]);
    await vi.waitFor(() => expect(row('Green tea')).toMatch(/Goods.*Green tea.*pcs/));
    expect(row('Green tea')).toContain('10%');
    expect(row('Delivery')).toMatch(/^—Delivery—/);
  });

  it('takes a discount typed as a percent, and closes back into the tab', async () => {
    await openSheet();

    await click(sheet()?.querySelector('button[aria-label$="discount % on Delivery"]'));
    // The cell edits in a popover, which opens at the end of the page, outside the sheet.
    await typeInto(
      document.querySelector<HTMLInputElement>('form:has(button[type="submit"]) input'),
      '5',
    );
    await click(button('Save'));

    await vi.waitFor(() =>
      expect(updates).toEqual([{ id: 'line-2', line: { discountPercent: 5, manualDiscount: 0 } }]),
    );

    await click(button('Fewer columns'));
    await vi.waitFor(() => expect(sheet()).toBeNull());
    expect(button('All columns')).toBeDefined();
  });
});
