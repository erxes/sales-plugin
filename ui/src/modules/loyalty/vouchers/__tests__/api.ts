import { StandardRPCJsonSerializer, StandardRPCSerializer } from '@orpc/client/standard';
import { type RecordRef, setPluginRuntime } from 'erxes-ui';
import { act } from 'react';
import { afterEach, vi } from 'vite-plus/test';
import { z } from 'zod';
import { now } from '~/test/deal.ts';
import type { VoucherCampaign, VoucherDetail } from '@/loyalty/vouchers/labels.ts';

// What the voucher screens' tests share: vouchers and a campaign as the API answers them, and a
// stand-in for the sales API and core that records what the screen sent.

const DAY = 24 * 60 * 60 * 1000;

/** A day from now, `days` ahead (or back when negative). */
export const inDays = (days: number) => new Date(Date.now() + days * DAY);

const OPEN_SALES = {
  minimumSpend: null,
  maximumSpend: null,
  productIds: [],
  excludeProductIds: [],
  categoryIds: [],
  excludeCategoryIds: [],
};

/** Bat's unused voucher of the Birthday campaign, 10% off and no end; `fields` change it. */
export const voucherOf = (fields: Partial<VoucherDetail> = {}): VoucherDetail => ({
  id: 'v-1',
  campaignId: 'camp-1',
  ownerType: 'customer',
  ownerId: 'cust-bat',
  status: 'new',
  voucherType: 'discount',
  kind: 'percent',
  value: 10,
  restrictions: OPEN_SALES,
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
  expiresAt: null,
  state: 'new',
  uses: [],
  history: [
    {
      id: 'h-1',
      voucherId: 'v-1',
      action: 'issued',
      targetType: null,
      targetId: null,
      note: '',
      createdBy: 'user-1',
      createdAt: now,
    },
  ],
  ...fields,
});

/** The Birthday campaign, giving 10% off from the start with no end; `fields` change it. */
export const campaignOf = (fields: Partial<VoucherCampaign> = {}): VoucherCampaign => ({
  id: 'camp-1',
  title: 'Birthday',
  description: '',
  status: 'active',
  startDate: null,
  endDate: null,
  finishDateOfUse: null,
  voucherType: 'discount',
  kind: 'percent',
  value: 10,
  restrictions: OPEN_SALES,
  bonusProductId: null,
  bonusCount: null,
  ownerLimit: null,
  ownerLimitPeriod: 'campaign',
  validityCount: null,
  validityUnit: 'month',
  buyScore: null,
  buyProgramId: null,
  createdBy: 'user-1',
  updatedBy: null,
  createdAt: now,
  updatedAt: now,
  issuedCount: 0,
  usedCount: 0,
  ...fields,
});

/** Core's customers by id, as its list answers them. */
const CUSTOMERS = [
  { id: 'cust-bat', firstName: 'Bat', lastName: 'Dorj', primaryEmail: null, primaryPhone: null },
  {
    id: 'cust-saraa',
    firstName: 'Saraa',
    lastName: 'Bold',
    primaryEmail: null,
    primaryPhone: null,
  },
];

/** The member signed in, giving and managing vouchers unless `permissions` says otherwise. */
export const meWith = (permissions = ['view', 'issue', 'export', 'manage']) => ({
  userId: 'user-1',
  canChange: true,
  permissions: permissions.map((action) => `sales.voucher.${action}`),
});

const serializer = new StandardRPCSerializer(new StandardRPCJsonSerializer());

/** A request in oRPC's RPC format; a procedure without input sends no `json`. */
const RpcBody = z.object({ json: z.unknown() }).partial();

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

/** Core's way to open a record in its side panel, and a draft. */
export type Open = (record: RecordRef) => void;

export type OpenNew = (contentType: string, defaults?: Record<string, unknown>) => void;

/** A request the screen sent the sales API: its procedure's path and its input. */
export type Sent = { path: string; input: unknown };

type Replies = Record<string, (input: unknown) => unknown>;

const coreReply = (path: string, query: URLSearchParams) => {
  if (path === '/core/v1/organization') return { currency: 'MNT' };

  if (path === '/core/v1/customers') {
    const ids = query.get('ids')?.split(',') ?? CUSTOMERS.map((customer) => customer.id);

    return { data: CUSTOMERS.filter((customer) => ids.includes(customer.id)), pageInfo: {} };
  }

  if (path === '/core/v1/products/lookup') return { data: [{ id: 'prod-coffee', name: 'Coffee' }] };

  return { data: [], pageInfo: {} };
};

/**
 * Answers the sales API by procedure (`/rpc/vouchers/list`) from `replies`, its dates kept as
 * dates, and core with two customers, a coffee and MNT. Returns what the screen sent the API.
 */
export const stubApi = (replies: Replies) => {
  const sent: Sent[] = [];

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
      const url = new URL(hrefOf(input));

      if (!url.pathname.startsWith('/rpc/')) {
        return Response.json(coreReply(url.pathname, url.searchParams));
      }

      const text = init?.body ? await new Response(init.body).text() : '';
      const body = text ? RpcBody.parse(JSON.parse(text)).json : undefined;
      const reply = replies[url.pathname];

      sent.push({ path: url.pathname, input: body });

      return Response.json(serializer.serialize(reply ? reply(body) : []));
    }),
  );

  return sent;
};

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

/** Lets queries answer and popups open. */
export const settle = () => act(async () => new Promise((done) => setTimeout(done, 30)));

/** The first button whose text or name is `name`. */
export const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (each) => each.textContent?.trim() === name || each.getAttribute('aria-label') === name,
  );

/** The inputs a screen sent to `path`, in order. */
export const inputsTo = (sent: Sent[], path: string) =>
  sent.filter((request) => request.path === path).map((request) => request.input);
