import { StandardRPCJsonSerializer, StandardRPCSerializer } from '@orpc/client/standard';
import type { Client } from '@sales/api';
import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { dealOf, noLoyalty, now } from '~/test/deal.ts';
import { click, render } from '~/test/render.ts';
import { DealLines } from '@/deals/record/DealLines.tsx';

type DealVouchers = Awaited<ReturnType<Client['vouchers']['ofDeal']>>;

type OnDeal = DealVouchers['bonus'][number];

/** `vouchers.setOnDeal`'s body in oRPC's RPC format. */
const SetBody = z.object({
  json: z.object({ dealId: z.string(), voucherId: z.string().nullable() }),
});

/** A 10% voucher of Birthday held on the deal, ending on Christmas Eve; `fields` change it. */
const voucherOf = (fields: Partial<OnDeal> = {}): OnDeal => ({
  id: 'voucher-1',
  campaignId: 'campaign-1',
  ownerType: 'customer',
  ownerId: 'customer-1',
  status: 'held',
  voucherType: 'discount',
  kind: 'percent',
  value: 10,
  restrictions: {
    minimumSpend: null,
    maximumSpend: null,
    categoryIds: [],
    excludeCategoryIds: [],
    productIds: [],
    excludeProductIds: [],
  },
  bonusProductId: null,
  bonusCount: null,
  bonusUsed: 0,
  endsAt: null,
  source: 'manual',
  sourceId: null,
  usedAt: null,
  cancelledAt: null,
  cancelledBy: null,
  cancelReason: null,
  createdBy: 'user-1',
  createdAt: now,
  updatedAt: now,
  campaignTitle: 'Birthday',
  expiresAt: new Date('2026-12-24T12:00:00Z'),
  state: 'held',
  units: 1,
  redeemed: false,
  ...fields,
});

/** Two free cups of the product behind `green`, given by themselves. */
const freeTea = voucherOf({
  id: 'bonus-1',
  campaignTitle: 'Free tea',
  status: 'new',
  state: 'new',
  voucherType: 'bonus',
  kind: null,
  value: 0,
  bonusProductId: 'green',
  bonusCount: 5,
  units: 2,
  expiresAt: null,
});

const TEA = { id: 'green', name: 'Green tea', currency: 'MNT', price: 120_000, unit: 'pcs' };

const rpc = new StandardRPCSerializer(new StandardRPCJsonSerializer());

let vouchers: DealVouchers = { open: true, picked: null, bonus: [], choices: [] };
let sent: z.infer<typeof SetBody>['json'][] = [];

const answers = (): Record<string, unknown> => ({
  '/rpc/me': {
    userId: 'user-1',
    permissions: ['sales.deal.view', 'sales.deal.manage'],
    canChange: true,
  },
  '/rpc/pipelines/get': { id: 'pipe-1', name: 'Sales', paymentTypes: [], stages: [] },
  '/rpc/coupons/ofDeal': null,
  '/rpc/vouchers/ofDeal': vouchers,
  '/rpc/loyaltyPoints/ofDeal': noLoyalty,
});

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  sent = [];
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

      if (path === '/rpc/vouchers/setOnDeal') {
        sent.push(SetBody.parse(JSON.parse(await new Response(init?.body).text())).json);

        return Response.json(rpc.serialize(vouchers));
      }

      const all = answers();

      return Response.json(rpc.serialize(path in all ? all[path] : []));
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const button = (label: string) =>
  [...document.querySelectorAll('button')].find(
    (each) => each.getAttribute('aria-label') === label || each.textContent === label,
  );

/** The totals bar under the lines, as it reads. */
const footer = () => document.body.textContent ?? '';

const renderTab = async () => {
  await render(<DealLines deal={dealOf()} disabled={false} />);
  await vi.waitFor(() => expect(button('Breakdown')).toBeDefined());
};

/** The voucher as the deal's pick, with why the deal can't be won with it; none by default. */
const pickedOf = (fields: Partial<OnDeal> = {}, reason: string | null = null) => ({
  ...voucherOf(fields),
  reason,
});

/** A choice of the customer's, locked with `reason` when the deal can't take it. */
const choiceOf = (fields: Partial<OnDeal>, reason: string | null = null) => ({
  ...voucherOf({ status: 'new', state: 'new', ...fields }),
  canPick: reason === null,
  reason,
});

describe("a deal's vouchers in its totals bar", () => {
  it('shows the picked voucher and the free units, and takes the voucher off', async () => {
    vouchers = { open: true, picked: pickedOf(), bonus: [freeTea], choices: [] };
    await renderTab();

    await vi.waitFor(() => expect(footer()).toContain('Birthday−10%until Dec 24, 2026'));
    await vi.waitFor(() => expect(footer()).toContain('Free tea2 × Green tea free'));
    expect(button('Pick a voucher')).toBeUndefined();

    await click(button('Take the voucher off'));

    await vi.waitFor(() => expect(sent).toEqual([{ dealId: 'deal-1', voucherId: null }]));
  });

  it('warns while the picked voucher takes nothing off the deal', async () => {
    const why = 'This voucher takes nothing off the deal: take it off or add what it covers';

    vouchers = { open: true, picked: pickedOf({}, why), bonus: [], choices: [] };
    await renderTab();

    await vi.waitFor(() => expect(footer()).toContain(`until Dec 24, 2026${why}`));
    expect(button('Take the voucher off')).toBeDefined();
  });

  it('keeps a voucher the won deal used, with no way to take it off', async () => {
    vouchers = {
      open: false,
      picked: pickedOf({ redeemed: true, state: 'used' }),
      bonus: [],
      choices: [],
    };
    await renderTab();

    await vi.waitFor(() => expect(footer()).toContain('until Dec 24, 2026Used'));
    expect(button('Take the voucher off')).toBeUndefined();
  });

  it('picks one of the customer’s vouchers; one the deal can’t take says why', async () => {
    const why = 'This voucher requires a minimum spend of MNT\u00a0500.00';

    vouchers = {
      open: true,
      picked: null,
      bonus: [],
      choices: [
        choiceOf({}),
        choiceOf({ id: 'voucher-2', campaignTitle: 'Big spender', expiresAt: null }, why),
      ],
    };
    await renderTab();
    await vi.waitFor(() => expect(button('Pick a voucher')).toBeDefined());
    await click(button('Pick a voucher'));

    const options = [...document.querySelectorAll('[role="option"]')];

    expect(
      options.map((option) => [option.textContent, option.getAttribute('aria-disabled')]),
    ).toEqual([
      ['Birthday −10% until Dec 24, 2026', 'false'],
      [`Big spender −10%${why}`, 'true'],
    ]);

    await click(options[0]);

    await vi.waitFor(() => expect(sent).toEqual([{ dealId: 'deal-1', voucherId: 'voucher-1' }]));
  });

  it('shows an open deal the customer’s vouchers even when it can take none, and why', async () => {
    const why = 'This voucher takes nothing off this deal';

    vouchers = { open: true, picked: null, bonus: [], choices: [choiceOf({}, why)] };
    await renderTab();
    await vi.waitFor(() => expect(button('Pick a voucher')).toBeDefined());
    await click(button('Pick a voucher'));

    expect(
      [...document.querySelectorAll('[role="option"]')].map((option) => [
        option.textContent,
        option.getAttribute('aria-disabled'),
      ]),
    ).toEqual([[`Birthday −10% until Dec 24, 2026${why}`, 'true']]);
  });

  it('offers nothing to pick once the deal is won, lost or archived', async () => {
    vouchers = {
      open: false,
      picked: null,
      bonus: [freeTea],
      choices: [choiceOf({}, 'The deal is lost: move it back to an open stage first')],
    };
    await renderTab();

    // The free units show from the same answer, so the choices have arrived too.
    await vi.waitFor(() => expect(footer()).toContain('Free tea'));
    expect(button('Pick a voucher')).toBeUndefined();
  });
});
