import { setPluginRuntime } from 'erxes-ui';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { DealLine, PaymentType } from '~/lib/types.ts';
import { dealOf, noLoyalty, noVouchers, now } from '~/test/deal.ts';
import { click, render, typeInto } from '~/test/render.ts';
import { DealLines } from '@/deals/record/DealLines.tsx';

/** `deals.update`'s body in oRPC's RPC format. */
const UpdateBody = z.object({
  json: z.object({
    id: z.string(),
    payments: z.record(z.string(), z.number()).optional(),
    foreignPayments: z
      .array(z.object({ type: z.string(), currency: z.string(), amount: z.number() }))
      .optional(),
    customerCode: z.string().optional(),
  }),
});

const PAYMENT_TYPES: PaymentType[] = [
  { type: 'card', title: 'Card' },
  { type: 'transfer', title: 'Transfer', requireCode: true },
  { type: 'barter', title: 'Barter', notSplit: true },
];

let sent: z.infer<typeof UpdateBody>['json'][] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

/** A line typed in by hand, used, in MNT. */
const lineOf = (id: string, amount: number): DealLine => ({
  id,
  dealId: 'deal-1',
  productId: null,
  name: `Service ${id}`,
  unit: null,
  currency: 'MNT',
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
  baseAmount: amount,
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

/** A deal of 3,000.00 MNT for customer `cust-1`, paid nothing yet. */
const deal = dealOf({
  customerId: 'cust-1',
  totalAmount: 300_000,
  lines: [lineOf('line-1', 100_000), lineOf('line-2', 200_000)],
});

const answers: Record<string, unknown> = {
  '/rpc/me': {
    userId: 'user-1',
    permissions: ['sales.deal.view', 'sales.deal.manage'],
    canChange: true,
  },
  '/rpc/pipelines/get': { id: 'pipe-1', name: 'Sales', paymentTypes: PAYMENT_TYPES, stages: [] },
  '/rpc/coupons/ofDeal': null,
  '/rpc/vouchers/ofDeal': noVouchers,
  '/rpc/loyaltyPoints/ofDeal': noLoyalty,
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

      if (path === '/rpc/deals/update') {
        sent.push(UpdateBody.parse(JSON.parse(await new Response(init?.body).text())).json);

        return Response.json({ json: deal });
      }

      return Response.json({ json: path in answers ? answers[path] : [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const button = (matches: (text: string) => boolean) =>
  [...document.querySelectorAll('button')].find((each) => matches(each.textContent ?? ''));

/** The toggle at the end of the totals, by its label and its key. */
const toggle = (label: string) => button((text) => text === `${label}$`);

const payButton = () => toggle('Pay');

const payArea = () => document.querySelector('form[aria-label="Payment"]');

/** Renders the tab and opens the pay area. */
const openPay = async () => {
  await render(<DealLines deal={deal} disabled={false} />);
  await vi.waitFor(() => expect(payButton()).toBeDefined());
  await click(payButton());
  await vi.waitFor(() => expect(payArea()).not.toBeNull());
};

const card = (title: string) =>
  [
    ...document.querySelectorAll<HTMLButtonElement>(
      'form[aria-label="Payment"] button[aria-pressed]',
    ),
  ].find((each) => each.textContent?.startsWith(title));

const amountBox = (title: string) =>
  document.querySelector<HTMLInputElement>(`input[aria-label="Amount of ${title}"]`);

const codeBox = (title: string) =>
  document.querySelector<HTMLInputElement>(`input[aria-label="Customer’s code for ${title}"]`);

const confirmButton = () =>
  document.querySelector<HTMLButtonElement>('form[aria-label="Payment"] button[type="submit"]');

const confirm = () => click(confirmButton());

describe('the deal’s pay area', () => {
  it('fills a picked type with what is left and saves what the member types', async () => {
    await openPay();
    await click(card('Card'));

    expect(amountBox('Card')?.value).toBe('3000.00');

    await typeInto(amountBox('Card'), '1000');
    await confirm();
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(sent[0]).toEqual({ id: 'deal-1', payments: { card: 100_000 }, foreignPayments: [] });
  });

  it('pays the rest in cash when nothing is typed', async () => {
    await openPay();
    await click(button((text) => text === 'Pay the rest and finish'));
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(sent[0]).toEqual({ id: 'deal-1', payments: { cash: 300_000 }, foreignPayments: [] });
  });

  it('asks for the customer’s code for a type that takes it', async () => {
    await openPay();
    await click(card('Transfer'));
    await typeInto(codeBox('Transfer'), 'cust-1');
    await confirm();
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(sent[0]).toEqual({
      id: 'deal-1',
      payments: { transfer: 300_000 },
      foreignPayments: [],
      customerCode: 'cust-1',
    });
  });

  it('holds back a type that takes the customer’s code until the code is typed', async () => {
    await openPay();
    await click(card('Transfer'));

    expect(document.body.textContent).toContain('Transfer needs the customer’s code');
    expect(confirmButton()?.disabled).toBe(true);

    await typeInto(codeBox('Transfer'), 'cust-1');

    expect(document.body.textContent).not.toContain('Transfer needs the customer’s code');
    expect(confirmButton()?.disabled).toBe(false);
  });

  it('holds back a type that pays alone beside another payment', async () => {
    await openPay();
    await click(card('Card'));
    await typeInto(amountBox('Card'), '1000');
    await click(card('Barter'));

    expect(document.body.textContent).toContain('Barter pays alone: take the other payments off');
    expect(confirmButton()?.disabled).toBe(true);

    // Taking the card off leaves the barter to pay the rest alone.
    await click(card('Card'));
    await confirm();
    await vi.waitFor(() => expect(sent).toHaveLength(1));

    expect(sent[0]).toEqual({ id: 'deal-1', payments: { barter: 200_000 }, foreignPayments: [] });
  });

  it('offers Payments, not Pay, once all is paid, and reads Close while open', async () => {
    await render(<DealLines deal={{ ...deal, payments: { cash: 300_000 } }} disabled={false} />);
    await vi.waitFor(() => expect(toggle('Payments')).toBeDefined());

    expect(payButton()).toBeUndefined();

    await click(toggle('Payments'));
    await vi.waitFor(() => expect(payArea()).not.toBeNull());
    await click(toggle('Close'));
    await vi.waitFor(() => expect(payArea()).toBeNull());

    expect(toggle('Payments')).toBeDefined();
  });
});
