import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { now } from '~/test/deal.ts';
import { calendarDay, click, dateField, render } from '~/test/render.ts';
import type { VoucherDetail as Voucher } from '@/loyalty/vouchers/labels.ts';
import {
  VoucherActions,
  VoucherDetail,
  VoucherSubtitle,
  VoucherSummary,
} from '@/loyalty/vouchers/record/VoucherPanel.tsx';
import { button, inputsTo, meWith, type Sent, settle, stubApi, voucherOf } from './api.ts';

const USED_ON_DEAL = {
  id: 'u-1',
  voucherId: 'v-1',
  targetType: 'deal' as const,
  targetId: 'deal-1',
  quantity: 1,
  redeemedAt: now,
  createdAt: now,
  updatedAt: now,
};

/** A step of the voucher's history, at `now`. */
const step = (fields: Partial<Voucher['history'][number]>) => ({
  id: `h-${fields.action ?? 'issued'}`,
  voucherId: 'v-1',
  action: 'issued' as const,
  targetType: null,
  targetId: null,
  note: '',
  createdBy: 'user-1',
  createdAt: now,
  ...fields,
});

let voucher = voucherOf();
let permissions = meWith();
let sent: Sent[] = [];

beforeEach(() => {
  voucher = voucherOf();
  permissions = meWith();
  sent = stubApi({
    '/rpc/me': () => permissions,
    '/rpc/vouchers/get': () => voucher,
    '/rpc/vouchers/cancel': () => voucher,
    '/rpc/vouchers/markUsed': () => voucher,
    '/rpc/vouchers/extend': () => voucher,
    '/rpc/vouchers/remove': () => ({ removed: ['v-1'], kept: [] }),
    '/rpc/deals/get': () => ({ id: 'deal-1', number: 'D-7', name: 'Fleet service' }),
  });
});

/** The voucher in core's panel: its header, key figures and Detail tab, once the voucher shows. */
const panel = async () => {
  await render(
    <MemoryRouter>
      <VoucherActions contentType="sales:voucher" contentId="v-1" />
      <VoucherSubtitle contentType="sales:voucher" contentId="v-1" />
      <VoucherSummary contentType="sales:voucher" contentId="v-1" />
      <VoucherDetail contentType="sales:voucher" contentId="v-1" />
    </MemoryRouter>,
  );
  await vi.waitFor(() => expect(document.body.textContent).toContain('Birthday'));
};

/** Once the member is known, so what they may not do stays hidden for that reason. */
const memberKnown = async () => {
  await vi.waitFor(() => expect(inputsTo(sent, '/rpc/me')).toHaveLength(1));
  await settle();
};

const text = () => document.body.textContent ?? '';

/** Types into a text area the way React hears it. */
const typeNote = async (label: string, note: string) => {
  const area = [...document.querySelectorAll('textarea')].find((each) =>
    each.labels[0]?.textContent.startsWith(label),
  );

  const descriptor = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value');

  if (!area) throw new Error(`No ${label}`);

  await act(async () => {
    descriptor?.set?.call(area, note);
    area.dispatchEvent(new Event('input', { bubbles: true }));
  });
};

const Extended = z.object({ id: z.string(), endsAt: z.string() });

describe('a voucher’s panel', () => {
  it('shows what it gives, whose it is, its campaign, the sale it was used on and its history', async () => {
    voucher = voucherOf({
      status: 'used',
      state: 'used',
      usedAt: now,
      uses: [USED_ON_DEAL],
      history: [
        step({ action: 'issued' }),
        step({ action: 'extended', note: '2026-12-31T12:00:00.000Z' }),
        step({ action: 'held', targetType: 'deal', targetId: 'deal-1', createdBy: 'plugin:pos' }),
        step({ action: 'used', targetType: 'deal', targetId: 'deal-1' }),
      ],
    });
    await panel();
    await vi.waitFor(() => expect(text()).toContain('Fleet service'));
    await memberKnown();

    expect(text()).toContain('−10%');
    expect(text()).toContain('Bat Dorj');
    expect(
      document.querySelector('a[href="/sales/settings/loyalty/vouchers/camp-1"]'),
    ).not.toBeNull();
    expect(text()).toContain('Extended to Dec 31, 2026');
    expect(text()).toContain('Held on a sale');
    expect(text()).toContain('pos');
    // Used, it changes no more: no cancelling, marking or moving its end.
    expect(button('Cancel voucher')).toBeUndefined();
    expect(button('Mark used')).toBeUndefined();
    expect(dateField('Expires')).toBeUndefined();
  });

  it('cancels an unused voucher saying why, and marks one used saying where', async () => {
    await panel();
    await vi.waitFor(() => expect(button('Cancel voucher')).toBeDefined());
    await click(button('Cancel voucher'));

    // Without a reason it asks for one, and cancels nothing.
    await click(button('Cancel voucher'));
    expect(text()).toContain('Write a few words');
    expect(inputsTo(sent, '/rpc/vouchers/cancel')).toEqual([]);

    await typeNote('Why cancel it', 'Asked for a refund');
    await click(button('Cancel voucher'));

    await vi.waitFor(() =>
      expect(inputsTo(sent, '/rpc/vouchers/cancel')).toEqual([
        { id: 'v-1', reason: 'Asked for a refund' },
      ]),
    );

    // Done, the form gives its place back to the next step.
    await vi.waitFor(() => expect(button('Mark used')).toBeDefined());
    await click(button('Mark used'));
    await typeNote('Where it was used', 'Paper slip at the till');
    await click(button('Mark used'));

    await vi.waitFor(() =>
      expect(inputsTo(sent, '/rpc/vouchers/markUsed')).toEqual([
        { id: 'v-1', note: 'Paper slip at the till' },
      ]),
    );
  });

  it('moves the end of a voucher on an open sale later, once the member agrees, and only that', async () => {
    const end = new Date(2027, 2, 10, 12);

    voucher = voucherOf({
      status: 'held',
      state: 'held',
      endsAt: end,
      expiresAt: end,
      uses: [{ ...USED_ON_DEAL, redeemedAt: null }],
    });
    await panel();
    await vi.waitFor(() => expect(dateField('Expires')).toBeDefined());

    expect(button('Cancel voucher')).toBeUndefined();
    expect(button('Mark used')).toBeUndefined();

    await click(dateField('Expires'));
    await click(calendarDay(20));
    await click(button('Confirm'));
    await vi.waitFor(() => expect(inputsTo(sent, '/rpc/vouchers/extend')).toHaveLength(1));

    const [extended] = inputsTo(sent, '/rpc/vouchers/extend').map((input) => Extended.parse(input));

    expect(extended?.id).toBe('v-1');
    // The picked day is its last: the voucher works all of it.
    expect(new Date(extended?.endsAt ?? 0)).toEqual(new Date(2027, 2, 20, 23, 59, 59, 999));
  });

  it('offers no change to a member who may only see vouchers', async () => {
    permissions = meWith(['view']);
    voucher = voucherOf({ expiresAt: new Date(2027, 2, 10), endsAt: new Date(2027, 2, 10) });
    await panel();
    await memberKnown();

    expect(text()).toContain('Unused');
    expect(button('Voucher actions')).toBeUndefined();
    expect(button('Cancel voucher')).toBeUndefined();
    expect(button('Mark used')).toBeUndefined();
    expect(dateField('Expires')).toBeUndefined();
  });

  it('deletes a voucher nothing used, once the member agrees', async () => {
    await panel();
    await vi.waitFor(() => expect(button('Voucher actions')).toBeDefined());
    await click(button('Voucher actions'));
    await click(
      [...document.querySelectorAll('[role="menuitem"]')].find((item) =>
        item.textContent?.includes('Delete'),
      ),
    );
    await click(button('Confirm'));

    await vi.waitFor(() =>
      expect(inputsTo(sent, '/rpc/vouchers/remove')).toEqual([{ ids: ['v-1'] }]),
    );
  });

  it('keeps deleting and marking used away from a bonus voucher a sale took units of', async () => {
    voucher = voucherOf({
      voucherType: 'bonus',
      kind: null,
      value: 0,
      bonusProductId: 'prod-coffee',
      bonusCount: 2,
      bonusUsed: 1,
      uses: [USED_ON_DEAL],
    });
    await panel();
    await vi.waitFor(() => expect(button('Cancel voucher')).toBeDefined());
    // The product's name comes in its own query, after the voucher.
    await vi.waitFor(() => expect(text()).toContain('2 × Coffee free'));

    expect(text()).toContain('1 / 2');
    expect(button('Mark used')).toBeUndefined();
    expect(button('Voucher actions')).toBeUndefined();
  });
});
