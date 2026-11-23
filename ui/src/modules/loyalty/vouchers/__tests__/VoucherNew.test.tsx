import { beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { click, render } from '~/test/render.ts';
import { VoucherNew } from '@/loyalty/vouchers/record/VoucherNew.tsx';
import { button, campaignOf, inDays, inputsTo, meWith, type Sent, stubApi } from './api.ts';

type Given = {
  issued: string[];
  refused: { ownerType: 'customer'; ownerId: string; reason: string }[];
};

let given: Given = { issued: [], refused: [] };
let sent: Sent[] = [];

beforeEach(() => {
  given = { issued: [], refused: [] };
  sent = stubApi({
    '/rpc/me': () => meWith(),
    '/rpc/voucherCampaigns/list': () => ({
      items: [campaignOf(), campaignOf({ id: 'camp-old', title: 'Summer', endDate: inDays(-10) })],
      nextCursor: null,
    }),
    '/rpc/vouchers/issue': () => given,
  });
});

/** The draft as core's side panel opens it, with what its opener passed. */
const draft = async (defaults: Record<string, unknown>) => {
  const onCreated = vi.fn<(id: string) => void>();
  const onCancel = vi.fn<() => void>();

  await render(<VoucherNew defaults={defaults} onCreated={onCreated} onCancel={onCancel} />);

  return { onCreated, onCancel };
};

const BAT_AND_SARAA = {
  campaignId: 'camp-1',
  ownerType: 'customer',
  ownerIds: ['cust-bat', 'cust-saraa'],
};

const text = () => document.body.textContent ?? '';

describe('giving vouchers', () => {
  it('gives each owner one, then says how many got one and who got none, with why', async () => {
    given = {
      issued: ['v-1'],
      refused: [
        {
          ownerType: 'customer',
          ownerId: 'cust-saraa',
          reason: 'Already got 1 voucher of this campaign',
        },
      ],
    };

    const { onCreated, onCancel } = await draft(BAT_AND_SARAA);

    await click(button('Give'));
    await vi.waitFor(() => expect(text()).toContain('1 voucher given'));

    expect(inputsTo(sent, '/rpc/vouchers/issue')).toEqual([
      {
        campaignId: 'camp-1',
        ownerType: 'customer',
        ownerIds: ['cust-bat', 'cust-saraa'],
        endsAt: null,
      },
    ]);
    expect(text()).toContain('1 got none:');
    expect(text()).toContain('Saraa Bold');
    expect(text()).toContain('Already got 1 voucher of this campaign');
    expect(onCreated).not.toHaveBeenCalled();

    await click(button('Close'));

    expect(onCancel).toHaveBeenCalledOnce();
  });

  it('opens the one voucher it gave in the draft’s place', async () => {
    given = { issued: ['v-9'], refused: [] };

    const { onCreated } = await draft({ ...BAT_AND_SARAA, ownerIds: ['cust-bat'] });

    await click(button('Give'));

    await vi.waitFor(() => expect(onCreated).toHaveBeenCalledWith('v-9'));
  });

  it('closes the draft once every owner got one', async () => {
    given = { issued: ['v-1', 'v-2'], refused: [] };

    const { onCreated, onCancel } = await draft(BAT_AND_SARAA);

    await click(button('Give'));

    await vi.waitFor(() => expect(onCancel).toHaveBeenCalledOnce());
    expect(onCreated).not.toHaveBeenCalled();
  });

  it('asks for a campaign and owners before giving', async () => {
    await draft({});
    await click(button('Give'));

    expect(text()).toContain('Pick a campaign');
    expect(text()).toContain('Pick who gets it');
    expect(inputsTo(sent, '/rpc/vouchers/issue')).toEqual([]);
  });
});
