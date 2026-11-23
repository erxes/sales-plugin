import { RecordOpenerProvider } from 'erxes-ui';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { MemoryRouter } from 'react-router-dom';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { now } from '~/test/deal.ts';
import { click, render } from '~/test/render.ts';
import { VouchersPage } from '@/loyalty/vouchers/VouchersPage.tsx';
import {
  button,
  campaignOf,
  inDays,
  inputsTo,
  meWith,
  type Open,
  type OpenNew,
  type Sent,
  stubApi,
  voucherOf,
} from './api.ts';

/** Bat's 10% voucher ending in three days, and Saraa's free coffees, all used. */
const LISTED = [
  voucherOf({ expiresAt: inDays(3), endsAt: inDays(3) }),
  voucherOf({
    id: 'v-2',
    ownerId: 'cust-saraa',
    campaignId: 'camp-2',
    campaignTitle: 'Free coffee',
    voucherType: 'bonus',
    kind: null,
    value: 0,
    bonusProductId: 'prod-coffee',
    bonusCount: 2,
    bonusUsed: 2,
    status: 'used',
    state: 'used',
    usedAt: now,
  }),
];

let permissions = meWith();
let sent: Sent[] = [];

beforeEach(() => {
  permissions = meWith();
  sent = stubApi({
    '/rpc/me': () => permissions,
    '/rpc/vouchers/list': () => ({ items: LISTED, nextCursor: null, totalCount: 2 }),
    '/rpc/voucherCampaigns/list': () => ({ items: [campaignOf()], nextCursor: null }),
  });
});

const page = (
  open: Open = vi.fn<Open>(),
  openNew: OpenNew = vi.fn<OpenNew>(),
  searchParams: Record<string, string> = {},
) =>
  render(
    <MemoryRouter initialEntries={['/sales/loyalty/vouchers']}>
      <NuqsTestingAdapter searchParams={searchParams}>
        <RecordOpenerProvider open={open} openNew={openNew}>
          <VouchersPage />
        </RecordOpenerProvider>
      </NuqsTestingAdapter>
    </MemoryRouter>,
  );

/** What a list request asks for. */
const Listed = z.object({ limit: z.number(), search: z.string(), filter: z.string() });

/** The "in 3 days" a voucher ending within a week shows. */
const soon = () =>
  [...document.querySelectorAll('span')].filter((span) =>
    /^in \d+ days$/.test(span.textContent ?? ''),
  );

/** The element holding exactly `text`, as a member sees it. */
const textOf = (text: string) =>
  [...document.querySelectorAll('span')].find((span) => span.textContent === text);

describe('the vouchers page', () => {
  it('lists what each voucher gives, its owner, campaign, state and end', async () => {
    await page();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Saraa Bold'));

    const text = document.body.textContent ?? '';

    expect(text).toContain('Bat Dorj');
    expect(textOf('−10%')).toBeDefined();
    expect(textOf('2 × Coffee free')).toBeDefined();
    expect(text).toContain('Free coffee');
    expect(textOf('Unused')).toBeDefined();
    expect(textOf('Used')).toBeDefined();
    // Bat's ends within a week, so it says how soon; Saraa's has no end.
    expect(soon()).toHaveLength(1);
    expect(textOf('No end')).toBeDefined();
    expect(button('Give vouchers')).toBeDefined();
    expect(button('Export')).toBeDefined();
  });

  it('asks the API for what the filter bar holds and the search', async () => {
    const rule = { path: 'subject.state', op: 'eq', value: 'expired' };

    await page(vi.fn<Open>(), vi.fn<OpenNew>(), {
      advanced: JSON.stringify({ match: 'all', rules: [rule] }),
      searchValue: 'Bat',
    });
    await vi.waitFor(() => expect(inputsTo(sent, '/rpc/vouchers/list')).not.toHaveLength(0));

    const input = Listed.parse(inputsTo(sent, '/rpc/vouchers/list')[0]);

    expect(input).toMatchObject({ limit: 50, search: 'Bat' });
    expect(input.filter).toContain('"subject.state"');
    expect(input.filter).toContain('"expired"');
  });

  it('opens a voucher in core’s side panel, and a draft to give more', async () => {
    const open = vi.fn<Open>();
    const openNew = vi.fn<OpenNew>();

    await page(open, openNew);
    await vi.waitFor(() => expect(textOf('−10%')).toBeDefined());
    await click(textOf('−10%'));

    expect(open).toHaveBeenCalledWith({ contentType: 'sales:voucher', contentId: 'v-1' });

    await click(button('Give vouchers'));

    expect(openNew.mock.calls.map(([type]) => type)).toEqual(['sales:voucher']);
  });

  it('offers giving and exporting only to members who may', async () => {
    permissions = meWith(['view']);
    await page();
    await vi.waitFor(() => expect(document.body.textContent).toContain('Bat Dorj'));

    expect(button('Give vouchers')).toBeUndefined();
    expect(button('Export')).toBeUndefined();
  });
});
