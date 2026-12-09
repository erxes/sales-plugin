import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { DealLine } from '~/lib/types.ts';
import { dealOf, noLoyalty, noVouchers, now } from '~/test/deal.ts';
import { click, render } from '~/test/render.ts';
import { DealLines } from '@/deals/record/DealLines.tsx';

/** `dealRates.refresh`'s body in oRPC's RPC format. */
const RefreshBody = z.object({ json: z.object({ dealId: z.string() }) });

/** A line typed in by hand, used. */
const lineOf = (
  id: string,
  { currency, amount, baseAmount }: Pick<DealLine, 'currency' | 'amount' | 'baseAmount'>,
): DealLine => ({
  id,
  dealId: 'deal-1',
  productId: null,
  name: `Service ${id}`,
  unit: null,
  currency,
  quantity: 1,
  unitPrice: amount,
  discountPercent: 0,
  manualDiscount: 0,
  pricingDiscount: 0,
  couponDiscount: 0,
  voucherDiscount: 0,
  discount: 0,
  taxPercent: 0,
  tax: 0,
  vatApplied: false,
  amount,
  baseAmount,
  used: true,
  bonus: false,
  assignedUserId: null,
  branchId: null,
  departmentId: null,
  startDate: null,
  endDate: null,
  order: 0,
  taxInfo: null,
  createdAt: now,
  updatedAt: now,
});

/**
 * A deal in MNT holding 1 USD = ₮3,450.50: $100.00 of advice (₮345,050.00) and ₮5,000.00 of
 * delivery, with $50.00 (₮172,525.00) paid by card.
 */
const deal = dealOf({
  totalAmount: 35_005_000,
  lines: [
    lineOf('line-1', { currency: 'USD', amount: 10_000, baseAmount: 34_505_000 }),
    lineOf('line-2', { currency: 'MNT', amount: 500_000, baseAmount: 500_000 }),
  ],
  foreignPayments: [{ type: 'card', currency: 'USD', amount: 5_000 }],
  rates: [
    {
      id: 'rate-1',
      dealId: 'deal-1',
      currency: 'USD',
      rate: 3450.5,
      rateDate: '2026-11-20',
      baseCurrency: 'MNT',
      createdBy: 'user-1',
      updatedBy: null,
      createdAt: now,
      updatedAt: now,
    },
  ],
});

let refreshed: string[] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  refreshed = [];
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

      const answers: Record<string, unknown> = {
        '/rpc/me': {
          userId: 'user-1',
          permissions: ['sales.deal.view', 'sales.deal.manage', 'sales.deal.change_prices'],
          canChange: true,
        },
        '/rpc/pipelines/get': { id: 'pipe-1', name: 'Sales', paymentTypes: [], stages: [] },
        '/rpc/coupons/ofDeal': null,
        '/rpc/vouchers/ofDeal': noVouchers,
        '/rpc/loyaltyPoints/ofDeal': noLoyalty,
      };

      if (path === '/rpc/dealRates/refresh') {
        const body = RefreshBody.parse(JSON.parse(await new Response(init?.body).text()));

        refreshed.push(body.json.dealId);

        return Response.json({ json: deal.rates });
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

/** The page's words, with every run of spaces (Intl's narrow ones too) as one. */
const words = () => document.body.textContent?.replaceAll(/\s+/g, ' ') ?? '';

/** The totals under the lines, label by label. */
const figure = (label: string) =>
  [...document.querySelectorAll('dl > div')]
    .find((each) => each.querySelector('dt')?.textContent === label)
    ?.querySelector('dd')
    ?.textContent?.replaceAll(/\s+/g, ' ');

const openBreakdown = async () => {
  await render(<DealLines deal={deal} disabled={false} />);
  await vi.waitFor(() => expect(button('Breakdown')).toBeDefined());
  await click(button('Breakdown'));
  await vi.waitFor(() => expect(words()).toContain('Total in MNT'));
};

describe('a deal selling in another currency', () => {
  it('totals its lines and payments in its own currency at the rate it holds', async () => {
    await render(<DealLines deal={deal} disabled={false} />);
    await vi.waitFor(() => expect(figure('Total')).toBeDefined());

    expect(figure('Total')).toBe('MNT 350,050.00');
    expect(figure('Paid')).toBe('MNT 172,525.00');
    expect(figure('Balance')).toBe('MNT 177,525.00');
  });

  it('shows the rate and its day in the breakdown, and takes today’s on a member’s word', async () => {
    await openBreakdown();

    expect(words()).toContain('1 USD = 3450.5 MNT, from Nov 20, 2026');
    expect(words()).toContain('MNT 345,050.00');

    await click(button('Use today’s rate'));
    await click(button('Confirm'));
    await vi.waitFor(() => expect(refreshed).toEqual(['deal-1']));
  });
});
