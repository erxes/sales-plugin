import { setPluginRuntime } from 'erxes-ui';
import { act } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { render } from '~/test/render.ts';
import { OverviewPage } from '@/loyalty/overview/OverviewPage.tsx';

const wallet = {
  id: 'wallet-1',
  name: 'Bonus',
  ownerType: 'customer',
  tierCount: 2,
  tierMeasure: null,
  members: 3,
  held: 1200,
  campaigns: [
    { id: 'camp-1', title: 'Everyday', earnsNowhere: false },
    { id: 'camp-2', title: 'Idle', earnsNowhere: true },
  ],
  payments: [],
  tierRules: 0,
  tierPos: [],
};

let overview: unknown;

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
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
    vi.fn(async (input: RequestInfo | URL) => {
      const path = new URL(hrefOf(input)).pathname;

      if (path === '/rpc/loyaltyOverview/get') return Response.json({ json: overview });

      if (path === '/rpc/me') {
        return Response.json({
          json: {
            userId: 'u1',
            canChange: true,
            permissions: ['sales.loyalty.view', 'sales.loyalty_wallet.manage'],
          },
        });
      }

      return Response.json({ json: [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const page = async () => {
  await render(
    <MemoryRouter>
      <OverviewPage />
    </MemoryRouter>,
  );
  await act(async () => new Promise((done) => setTimeout(done, 20)));

  return document.body.textContent ?? '';
};

describe('the loyalty overview', () => {
  it('says what each wallet earns from, what takes it, and what is left to set up', async () => {
    const staff = {
      ...wallet,
      id: 'wallet-2',
      name: 'Staff',
      members: 1,
      held: 50,
      payments: ['Main'],
      tierRules: 1,
      tierPos: ['Front till'],
    };

    overview = { wallets: [wallet, staff], activeCouponCampaigns: 1, activeVoucherCampaigns: 2 };

    const text = await page();

    expect(text).toContain('3 members hold 1,200 points');
    expect(text).toContain('1 member holds 50 points');
    expect(text).toContain('Main takes it as a payment.');
    expect(text).toContain('Deals set tiers by their amount (1 rule).');
    expect(text).toContain('Front till sets tiers by the order’s amount.');
    expect(text).toContain('Idle: no deal stage or POS earns it yet.');
    expect(text).toContain('No pipeline or POS takes it as a payment yet.');
    expect(text).toContain('Nothing sets its tiers yet.');
    expect(text).toContain('1 coupon campaign runs.');
    expect(text).toContain('2 voucher campaigns run.');
  });

  it('starts an organisation without wallets at adding one', async () => {
    overview = { wallets: [], activeCouponCampaigns: 0, activeVoucherCampaigns: 0 };

    const text = await page();

    expect(text).toContain('Start with a wallet');
    expect(text).toContain('Add wallet');
  });
});
