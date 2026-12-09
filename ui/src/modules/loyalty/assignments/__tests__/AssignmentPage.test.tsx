import { RecordOpenerProvider, setPluginRuntime } from 'erxes-ui';
import { act } from 'react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import { now } from '~/test/deal.ts';
import { click, render, typeInto } from '~/test/render.ts';
import { AssignmentPage } from '@/loyalty/assignments/AssignmentPage.tsx';
import type { Assignment, AssignmentAward } from '@/loyalty/assignments/labels.ts';
import type { VoucherCampaign } from '@/loyalty/vouchers/labels.ts';

/** A save's body in oRPC's RPC format. */
const SaveBody = z.object({ json: z.record(z.string(), z.unknown()) });

/** An assignment that gave a voucher of "Welcome" to two picked customers; `fields` change it. */
const assignmentOf = (fields: Partial<Assignment> = {}): Assignment => ({
  id: 'as-1',
  title: 'Welcome voucher',
  description: '',
  status: 'done',
  ownerType: 'customer',
  audience: 'owners',
  segmentId: null,
  ownerIds: ['cust-1', 'cust-2'],
  reward: 'voucher',
  programId: null,
  points: null,
  couponCampaignId: null,
  voucherCampaignId: 'camp-1',
  tier: null,
  schedule: 'once',
  runAt: null,
  endsAt: null,
  lastRunAt: now,
  createdBy: 'user-1',
  updatedBy: null,
  createdAt: now,
  updatedAt: now,
  awarded: 2,
  skipped: 0,
  failed: 0,
  ...fields,
});

const awardOf = (fields: Partial<AssignmentAward>): AssignmentAward => ({
  id: 'award-1',
  assignmentId: 'as-1',
  runId: 'run-1',
  ownerType: 'customer',
  ownerId: 'cust-1',
  status: 'awarded',
  reason: null,
  entryId: null,
  couponId: null,
  voucherId: 'voucher-1',
  tier: null,
  createdAt: now,
  updatedAt: now,
  couponCode: null,
  voucherState: 'new',
  ...fields,
});

const campaign: VoucherCampaign = {
  id: 'camp-1',
  title: 'Welcome',
  description: '',
  status: 'active',
  startDate: null,
  endDate: null,
  finishDateOfUse: null,
  voucherType: 'discount',
  kind: 'percent',
  value: 10,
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
  issuedCount: 2,
  usedCount: 0,
};

let assignment = assignmentOf();
let awards: AssignmentAward[] = [];
let sent: Record<string, unknown>[] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

/** What the page reads, by procedure; anything else answers empty. */
const answers = (): Record<string, unknown> => ({
  '/rpc/me': {
    userId: 'user-1',
    canChange: true,
    permissions: ['sales.loyalty.view', 'sales.loyalty_assignment.manage', 'sales.voucher.view'],
  },
  '/rpc/loyaltyAssignments/get': assignment,
  '/rpc/loyaltyAssignments/runs': { items: [], nextCursor: null },
  '/rpc/loyaltyAssignments/awards': { items: awards, nextCursor: null, totalCount: awards.length },
  '/rpc/loyaltyAssignments/preview': { count: 2, capped: false, ownerIds: assignment.ownerIds },
  '/rpc/voucherCampaigns/list': { items: [campaign], nextCursor: null },
});

beforeEach(() => {
  assignment = assignmentOf();
  awards = [];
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

      if (path === '/core/v1/auth/me') return Response.json({ user: { id: 'user-1' } });

      if (path === '/rpc/loyaltyAssignments/update') {
        sent.push(SaveBody.parse(JSON.parse(await new Response(init?.body).text())).json);

        return Response.json({ json: assignment });
      }

      return Response.json({ json: answers()[path] ?? [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)));

type Opened = (record: { contentType: string; contentId: string }) => void;

/** The assignment's page, inside a host that records what it opens in its side panel. */
const page = async (opened: Opened) => {
  await render(
    <RecordOpenerProvider open={opened}>
      <MemoryRouter initialEntries={['/as-1']}>
        <Routes>
          <Route path="/:id" element={<AssignmentPage />} />
        </Routes>
      </MemoryRouter>
    </RecordOpenerProvider>,
  );
  await settle();
};

const button = (name: string) =>
  [...document.querySelectorAll('button')].find((each) => each.textContent === name);

/** The picker whose label starts its name, as screen readers hear it: "Reward: Voucher". */
const picker = (label: string) =>
  [...document.querySelectorAll('button')].find((each) =>
    each.textContent?.startsWith(`${label}: `),
  );

const choose = async (label: string, option: string) => {
  await click(picker(label));
  await click(
    [...document.querySelectorAll('[role="option"]')].find((each) => each.textContent === option),
  );
};

describe('an assignment that gives vouchers', () => {
  it('says what it gives, and shows the voucher each owner got, opening it', async () => {
    const opened = vi.fn<Opened>();

    awards = [
      awardOf({}),
      awardOf({ id: 'award-2', ownerId: 'cust-2', voucherId: 'voucher-2', voucherState: null }),
    ];
    await page(opened);

    const text = document.body.textContent ?? '';

    expect(text).toContain('Gives one voucher of Welcome to each of the 2 picked customers, once.');
    expect(picker('Reward')?.textContent).toBe('Reward: Voucher');
    expect(picker('Voucher campaign')?.textContent).toBe('Voucher campaign: Welcome');
    // The second owner's voucher was removed since.
    expect(text).toContain('Voucher removed');

    await click(button('Voucher: Unused'));

    expect(opened.mock.calls[0]?.[0]).toMatchObject({
      contentType: 'sales:voucher',
      contentId: 'voucher-1',
    });
  });

  it('asks for the campaign a new voucher reward gives, then saves it', async () => {
    assignment = assignmentOf({
      status: 'draft',
      reward: 'points',
      programId: 'program-1',
      points: 100,
      voucherCampaignId: null,
      lastRunAt: null,
      awarded: 0,
    });
    await page(vi.fn<Opened>());
    await choose('Reward', 'Voucher');
    await click(button('Save'));
    await settle();

    expect(document.body.textContent).toContain('Pick a campaign');
    expect(sent).toEqual([]);

    await choose('Voucher campaign', 'Welcome');
    await click(button('Save'));
    await settle();

    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ id: 'as-1', reward: 'voucher', voucherCampaignId: 'camp-1' });
  });
});

/** A draft giving 100 points of a programme to two picked customers. */
const pointsDraft = () =>
  assignmentOf({
    status: 'draft',
    reward: 'points',
    programId: 'program-1',
    points: 100,
    voucherCampaignId: null,
    lastRunAt: null,
    awarded: 0,
  });

describe('an assignment that gives points', () => {
  it('saves whole points only', async () => {
    assignment = pointsDraft();
    await page(vi.fn<Opened>());
    await typeInto(document.querySelector<HTMLInputElement>('input[name="points"]'), '2.5');
    await click(button('Save'));
    await settle();

    expect(document.body.textContent).toContain('Whole points, more than zero');
    expect(sent).toEqual([]);

    await typeInto(document.querySelector<HTMLInputElement>('input[name="points"]'), '3');
    await click(button('Save'));
    await settle();

    expect(sent).toEqual([expect.objectContaining({ reward: 'points', points: 3 })]);
  });

  it('gives team members a coupon code instead, as they hold no points or tiers', async () => {
    assignment = pointsDraft();
    await page(vi.fn<Opened>());
    await choose('Owner type', 'Team member');

    expect(picker('Reward')?.textContent).toBe('Reward: Coupon');

    await click(picker('Reward'));

    const offered = [...document.querySelectorAll('[role="option"]')].map(
      (each) => each.textContent,
    );

    expect(offered).toEqual(['Coupon', 'Voucher']);
  });
});
