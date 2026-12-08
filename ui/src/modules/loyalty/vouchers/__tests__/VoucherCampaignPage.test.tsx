import { setPluginRuntime } from 'erxes-ui';
import { act } from 'react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { now } from '~/test/deal.ts';
import { click, render, tab, typeInto } from '~/test/render.ts';
import type { VoucherCampaign } from '@/loyalty/vouchers/labels.ts';
import { VoucherCampaignPage } from '@/loyalty/vouchers/settings/VoucherCampaignPage.tsx';

/** A save's body in oRPC's RPC format. */
const SaveBody = z.object({ json: z.record(z.string(), z.unknown()) });

/** A discount campaign taking ₮5,000 off, that has given nothing; `fields` change it. */
const campaignOf = (fields: Partial<VoucherCampaign> = {}): VoucherCampaign => ({
  id: 'camp-1',
  title: 'Birthday',
  description: '',
  status: 'active',
  startDate: null,
  endDate: null,
  finishDateOfUse: null,
  voucherType: 'discount',
  kind: 'amount',
  value: 500_000,
  restrictions: {
    minimumSpend: null,
    maximumSpend: null,
    productIds: [],
    excludeProductIds: [],
    categoryIds: [],
    excludeCategoryIds: [],
  },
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

let campaign = campaignOf();
let sent: { path: string; body: Record<string, unknown> }[] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  campaign = campaignOf();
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

      if (path === '/core/v1/organization') return Response.json({ currency: 'MNT' });

      if (path === '/rpc/me') {
        return Response.json({
          json: {
            userId: 'user-1',
            permissions: ['sales.voucher.view', 'sales.voucher.manage'],
            canChange: true,
          },
        });
      }

      if (path === '/rpc/voucherCampaigns/get') return Response.json({ json: campaign });

      if (path === '/rpc/voucherCampaigns/create' || path === '/rpc/voucherCampaigns/update') {
        const body = SaveBody.parse(JSON.parse(await new Response(init?.body).text())).json;

        sent.push({ path, body });

        return Response.json({ json: campaign });
      }

      return Response.json({ json: [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const page = (id: string) =>
  render(
    <MemoryRouter initialEntries={[`/${id}`]}>
      <NuqsTestingAdapter>
        <Routes>
          <Route path="/:id" element={<VoucherCampaignPage />} />
        </Routes>
      </NuqsTestingAdapter>
    </MemoryRouter>,
  );

const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)));

const input = (name: string) => document.querySelector<HTMLInputElement>(`input[name="${name}"]`);

const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (each) => each.textContent === name || each.getAttribute('aria-label') === name,
  );

/** The picker whose label starts its name, as screen readers hear it: "Voucher type: Discount". */
const picker = (label: string) =>
  [...document.querySelectorAll('button')].find((each) =>
    each.textContent?.startsWith(`${label}: `),
  );

describe('a voucher campaign’s page', () => {
  it('saves a new campaign open on both ends, with spends in the smallest unit', async () => {
    await page('new');
    await settle();
    await typeInto(input('title'), 'Birthday');
    await click(button('Next: What it gives'));
    await typeInto(input('value'), '15');
    await click(tab('Restrictions'));
    await typeInto(input('minimumSpend'), '50');
    await click(button('Save'));
    await settle();

    expect(sent.map((save) => save.path)).toEqual(['/rpc/voucherCampaigns/create']);
    expect(sent[0]?.body).toMatchObject({
      title: 'Birthday',
      status: 'active',
      voucherType: 'discount',
      kind: 'percent',
      value: 15,
      startDate: null,
      endDate: null,
      finishDateOfUse: null,
      restrictions: { minimumSpend: 5000, maximumSpend: null },
      ownerLimit: null,
      validityCount: null,
      buyScore: null,
      buyProgramId: null,
    });
  });

  it('asks for a title and what a discount takes off before saving', async () => {
    await page('new');
    await settle();
    await click(button('Save'));
    await settle();

    const text = document.body.textContent ?? '';

    expect(text).toContain('A title is needed');
    expect(text).toContain('How much it takes off');
    expect(tab('Campaign')?.textContent).toContain('Needs a fix');
    expect(tab('What it gives')?.textContent).toContain('Needs a fix');
    expect(sent).toEqual([]);
  });

  it('prices its vouchers in whole points, one or more, from a programme', async () => {
    await page('new');
    await settle();
    await typeInto(input('title'), 'Birthday');
    await click(button('Next: What it gives'));
    await typeInto(input('value'), '15');
    await click(tab('Buying with points'));
    await typeInto(input('buyScore'), '0');
    await click(button('Save'));
    await settle();

    const text = document.body.textContent ?? '';

    expect(text).toContain('A whole number, 1 or more');
    expect(text).toContain('Pick the programme the points come from');
    expect(sent).toEqual([]);
  });

  it('keeps the type of a campaign that has given vouchers, and saves its amount as it was', async () => {
    campaign = campaignOf({ issuedCount: 3, usedCount: 1 });
    await page('camp-1');
    await settle();

    expect(document.body.textContent).toContain('It has given 3 vouchers, so its type stays.');
    expect(picker('Voucher type')?.disabled).toBe(true);

    await typeInto(input('title'), 'Name day');
    await click(button('Save'));
    await settle();

    expect(sent.map((save) => save.path)).toEqual(['/rpc/voucherCampaigns/update']);
    expect(sent[0]?.body).toMatchObject({
      id: 'camp-1',
      title: 'Name day',
      voucherType: 'discount',
      kind: 'amount',
      value: 500_000,
    });
  });

  it('shows a bonus campaign its product and units, and no restrictions', async () => {
    campaign = campaignOf({
      voucherType: 'bonus',
      kind: null,
      value: 0,
      bonusProductId: 'product-coffee',
      bonusCount: 2,
    });
    await page('camp-1');
    await settle();

    const text = document.body.textContent ?? '';

    expect(input('bonusCount')?.value).toBe('2');
    expect(text).toContain('Bonus product');
    expect(text).not.toContain('Minimum spend');
    expect(tab('Restrictions')).toBeUndefined();
    expect(picker('Voucher type')?.disabled).toBe(false);
  });
});
