import { setPluginRuntime } from 'erxes-ui';
import { act } from 'react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { LoyaltyWallet, PosDetail } from '~/lib/types.ts';
import { now } from '~/test/deal.ts';
import { click, render, tab, typeInto } from '~/test/render.ts';
import { PosPage } from '@/pos/settings/PosPage.tsx';

/** `pos.update`'s body in oRPC's RPC format. */
const UpdateBody = z.object({ json: z.record(z.string(), z.unknown()) });

/** A till taking neither coupons nor vouchers; `fields` change it. */
const posOf = (fields: Partial<PosDetail> = {}): PosDetail => ({
  id: 'pos-1',
  name: 'Front till',
  description: null,
  isOnline: false,
  orderPassword: null,
  pdomain: null,
  adminIds: [],
  cashierIds: [],
  branchId: null,
  departmentId: null,
  allowBranchIds: [],
  productDetails: [],
  paymentTypes: [],
  serviceChargePercent: 0,
  serviceChargeProductId: null,
  beginNumber: null,
  maxSkipNumber: null,
  allowTypes: [],
  categoryProducts: [],
  initialCategoryIds: [],
  kioskExcludeCategoryIds: [],
  kioskExcludeProductIds: [],
  showRemainder: false,
  checkRemainder: false,
  checkExcludeCategoryIds: [],
  saveRemainder: false,
  banFractions: false,
  issueEbarimt: false,
  acceptCoupons: false,
  acceptVouchers: false,
  earnCampaignId: null,
  earnTier: null,
  waitingScreen: {},
  kioskMachine: {},
  kitchenScreen: {},
  uiOptions: {},
  deliveryConfig: {},
  cardsConfig: {},
  permissionConfig: {},
  customerCreateConfig: {},
  paymentGatewayIds: [],
  ebarimtId: null,
  lastSyncedAt: null,
  configRevision: 0,
  createdBy: 'user-1',
  createdAt: now,
  updatedAt: now,
  productGroups: [],
  slots: [],
  ...fields,
});

let pos = posOf();
let sent: Record<string, unknown>[] = [];
let permissions: string[] = [];

/** A customer wallet without tiers whose points pay any part of a sale. */
const WALLET = {
  id: 'wallet-1',
  name: 'Points',
  ownerType: 'customer',
  archivedAt: null,
  pointValue: 100,
  spendRules: { maxShare: null, minBalance: null, step: null },
  tiers: [],
  tierMeasure: null,
} satisfies Partial<LoyaltyWallet>;

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  pos = posOf();
  sent = [];
  permissions = ['sales.pos.view', 'sales.pos.manage'];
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

      if (path === '/core/v1/organization') return Response.json({ currency: 'MNT' });

      if (path === '/core/v1/auth/me') return Response.json({ user: { id: 'user-1' } });

      if (path === '/rpc/me') {
        return Response.json({ json: { userId: 'user-1', permissions, canChange: true } });
      }

      if (path === '/rpc/pos/get') return Response.json({ json: pos });

      if (path === '/rpc/loyaltyWallets/list') return Response.json({ json: [WALLET] });

      if (path === '/rpc/payments/options') {
        return Response.json({ json: { gateways: [], ebarimtConfigs: [] } });
      }

      if (path === '/rpc/pos/update') {
        sent.push(UpdateBody.parse(JSON.parse(await new Response(init?.body).text())).json);

        return Response.json({ json: pos });
      }

      return Response.json({ json: [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const page = () =>
  render(
    <MemoryRouter initialEntries={['/pos-1']}>
      <NuqsTestingAdapter>
        <Routes>
          <Route path="/:posId" element={<PosPage />} />
        </Routes>
      </NuqsTestingAdapter>
    </MemoryRouter>,
  );

const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)));

const button = (name: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent === name);

/** The switch beside the setting labelled `label`. */
const switchOf = (label: string) =>
  [...document.querySelectorAll('label')]
    .find((each) => each.textContent === label)
    ?.closest('[data-slot="form-item"], div:has(> div > label)')
    ?.querySelector('[role="switch"]');

describe('a POS’s settings page', () => {
  it('turns on taking loyalty vouchers', async () => {
    await page();
    await settle();
    await click(tab('Selling rules'));
    await click(switchOf('Accept loyalty vouchers'));
    await click(button('Save'));
    await settle();

    expect(sent).toMatchObject([{ id: 'pos-1', acceptVouchers: true, acceptCoupons: false }]);
  });

  it('saves a wallet picked to pay with points, whose row has no code to type', async () => {
    permissions = [...permissions, 'sales.loyalty.view'];
    await page();
    await settle();
    await click(tab('Payment types'));
    await click(document.getElementById('pay-with-points'));
    await click(
      [...document.querySelectorAll('button')].find((each) =>
        each.textContent?.startsWith('Wallets: '),
      ),
    );
    await click(
      [...document.querySelectorAll('[role="option"]')].find(
        (each) => each.textContent === WALLET.name,
      ),
    );
    await click(button('Save'));
    await settle();

    expect(sent).toMatchObject([
      { id: 'pos-1', paymentTypes: [{ walletId: WALLET.id, title: WALLET.name }] },
    ]);
  });

  it('keeps taking vouchers when another setting is saved', async () => {
    pos = posOf({ acceptVouchers: true });
    await page();
    await settle();
    await typeInto(document.querySelector<HTMLInputElement>('input[name="name"]'), 'Back till');
    await click(button('Save'));
    await settle();

    expect(sent).toMatchObject([{ name: 'Back till', acceptVouchers: true }]);
  });
});
