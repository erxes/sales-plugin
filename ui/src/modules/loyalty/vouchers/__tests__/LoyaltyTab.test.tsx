import { RecordOpenerProvider } from 'erxes-ui';
import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { click, render } from '~/test/render.ts';
import { LoyaltyTab } from '@/loyalty/LoyaltyTab.tsx';
import {
  button,
  inDays,
  inputsTo,
  meWith,
  type Open,
  type OpenNew,
  type Sent,
  stubApi,
  voucherOf,
} from './api.ts';

/** Bat's 10% voucher that still works, and the welcome one Bat used. */
const RUNNING = voucherOf({ id: 'v-open', expiresAt: inDays(30), endsAt: inDays(30) });

const USED = voucherOf({
  id: 'v-used',
  campaignTitle: 'Welcome',
  kind: 'amount',
  value: 500_000,
  status: 'used',
  state: 'used',
});

const Listed = z.object({ ownerType: z.string(), ownerId: z.string(), filter: z.string() });

let permissions = meWith();
let sent: Sent[] = [];

beforeEach(() => {
  permissions = meWith();
  sent = stubApi({
    '/rpc/me': () => permissions,
    '/rpc/loyaltyAccounts/ofOwner': () => null,
    // The vouchers that still work are asked for apart from the rest.
    '/rpc/vouchers/list': (input) => ({
      items: Listed.parse(input).filter.includes('"held"') ? [RUNNING] : [USED],
      nextCursor: null,
      totalCount: 1,
    }),
  });
});

const tab = async (open: Open = vi.fn<Open>(), openNew: OpenNew = vi.fn<OpenNew>()) => {
  await render(
    <RecordOpenerProvider open={open} openNew={openNew}>
      <LoyaltyTab
        contentType="core:customer"
        contentId="cust-bat"
        customerIds={['cust-bat']}
        companyIds={[]}
      />
    </RecordOpenerProvider>,
  );
};

/** The voucher rows, as a member reads them top to bottom. */
const rows = () => [...document.querySelectorAll('li button')].map((row) => row.textContent ?? '');

describe('the vouchers on a customer’s Loyalty tab', () => {
  it('lists theirs that still work first, with what each gives, its state and end', async () => {
    const open = vi.fn<Open>();

    await tab(open);
    await vi.waitFor(() => expect(rows()).toHaveLength(2));

    expect(inputsTo(sent, '/rpc/vouchers/list').map((input) => Listed.parse(input))).toEqual([
      expect.objectContaining({ ownerType: 'customer', ownerId: 'cust-bat' }),
      expect.objectContaining({ ownerType: 'customer', ownerId: 'cust-bat' }),
    ]);

    const [first = '', second = ''] = rows();

    expect(first).toContain('Birthday');
    expect(first).toContain('−10%');
    expect(first).toContain('Unused');
    expect(first).toContain('Until');
    expect(second).toContain('Welcome');
    expect(second).toContain('Used');
    expect(second).toContain('No end');

    await click([...document.querySelectorAll('li button')].at(0));

    expect(open).toHaveBeenCalledWith({ contentType: 'sales:voucher', contentId: 'v-open' });
  });

  it('opens a draft giving them a voucher', async () => {
    const openNew = vi.fn<OpenNew>();

    await tab(vi.fn<Open>(), openNew);
    await vi.waitFor(() => expect(button('Give a voucher')).toBeDefined());
    await click(button('Give a voucher'));

    expect(openNew).toHaveBeenCalledWith('sales:voucher', {
      ownerType: 'customer',
      ownerIds: ['cust-bat'],
    });
  });

  it('shows vouchers only to members who may see them, and giving to those who may give', async () => {
    permissions = meWith(['view']);
    await tab();

    // The vouchers show once the member is known.
    await vi.waitFor(() => expect(rows()).toHaveLength(2));
    expect(button('Give a voucher')).toBeUndefined();
  });

  it('says so to a member who may see neither points nor vouchers', async () => {
    permissions = meWith([]);
    await tab();

    await vi.waitFor(() =>
      expect(document.body.textContent).toContain('You don’t have access to loyalty.'),
    );
    expect(inputsTo(sent, '/rpc/vouchers/list')).toEqual([]);
  });
});
