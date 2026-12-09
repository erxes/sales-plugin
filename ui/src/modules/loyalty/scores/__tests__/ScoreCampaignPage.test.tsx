import { setPluginRuntime } from 'erxes-ui';
import { act } from 'react';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test';
import { z } from 'zod';
import type { LoyaltyProgram } from '~/lib/types.ts';
import { now } from '~/test/deal.ts';
import { click, render, tab, typeInto } from '~/test/render.ts';
import type { DealRule, ScoreCampaign } from '@/loyalty/scores/labels.ts';
import { ScoreCampaignPage } from '@/loyalty/scores/settings/ScoreCampaignPage.tsx';

/** `scoreCampaigns.update`'s body in oRPC's RPC format: the fields this test reads. */
const UpdateBody = z.object({
  json: z.object({
    id: z.string(),
    title: z.string(),
    moneyPerPoint: z.number().nullable(),
    dealRules: z.array(z.unknown()),
  }),
});

/** Deals of the Main pipeline earn at Won and give back at Lost. */
const rule: DealRule = {
  id: 'rule-1',
  reach: 'specific_stages',
  boardId: 'board-1',
  pipelineId: 'pipe-1',
  earnProbability: null,
  earnStageIds: ['won'],
  refundProbability: null,
  refundStageIds: ['lost'],
  campaignId: 'camp-1',
  programId: null,
  bands: [],
  onlyUpgrade: false,
  createdBy: 'user-1',
  updatedBy: null,
  createdAt: now,
  updatedAt: now,
  boardName: 'Sales',
  pipelineName: 'Main',
  earnStageNames: ['Won'],
  refundStageNames: ['Lost'],
};

const campaign: ScoreCampaign = {
  id: 'camp-1',
  title: 'Points',
  description: '',
  order: 0,
  status: 'active',
  programId: 'program-1',
  moneyPerPoint: null,
  earnSegmentId: null,
  earnTable: {
    amountSource: 'paid',
    rounding: 'floor',
    rows: [
      {
        key: 'base',
        name: 'Base',
        kind: 'base',
        valueType: 'percent',
        values: { all: 10 },
        cap: null,
        conditions: {
          minAmount: null,
          maxAmount: null,
          firstPurchase: false,
          sources: [],
          products: null,
        },
      },
    ],
  },
  restrictions: { productIds: [], excludeProductIds: [], categoryIds: [], excludeCategoryIds: [] },
  discountCheck: false,
  createdBy: 'user-1',
  updatedBy: null,
  createdAt: now,
  updatedAt: now,
  programName: 'Points',
  dealRules: [rule],
  posNames: ['Front till'],
};

/** Core's programme the campaign earns into, listing Sales. */
const program: LoyaltyProgram = {
  id: 'program-1',
  name: 'Points',
  pointValue: 100,
  tiers: [],
  archived: false,
};

const answers: Record<string, unknown> = {
  '/rpc/loyaltyPrograms/list': [program],
  '/rpc/me': {
    userId: 'user-1',
    permissions: ['sales.loyalty.view', 'sales.loyalty_campaign.manage'],
    canChange: true,
  },
  '/rpc/scoreCampaigns/get': campaign,
  '/rpc/boards/list': [
    { id: 'board-1', name: 'Sales', pipelines: [{ id: 'pipe-1', name: 'Main' }] },
  ],
  '/rpc/pipelines/get': {
    id: 'pipe-1',
    name: 'Main',
    stages: [
      { id: 'new', name: 'New' },
      { id: 'won', name: 'Won' },
      { id: 'lost', name: 'Lost' },
    ],
  },
};

let sent: z.infer<typeof UpdateBody>['json'][] = [];

/** The earning tables the preview asked the API about, in order. */
let previewed: string[] = [];

const hrefOf = (input: RequestInfo | URL) => {
  if (typeof input === 'string') return input;

  return input instanceof URL ? input.href : input.url;
};

beforeEach(() => {
  sent = [];
  previewed = [];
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

      if (path === '/rpc/scoreCampaigns/tablePreview') {
        previewed.push(await new Response(init?.body).text());

        return Response.json({ json: [] });
      }

      if (path === '/rpc/scoreCampaigns/update') {
        sent.push(UpdateBody.parse(JSON.parse(await new Response(init?.body).text())).json);

        return Response.json({ json: campaign });
      }

      return Response.json({ json: path in answers ? answers[path] : [] });
    }),
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  setPluginRuntime(null);
});

const page = () =>
  render(
    <MemoryRouter initialEntries={['/camp-1']}>
      <NuqsTestingAdapter>
        <Routes>
          <Route path="/:id" element={<ScoreCampaignPage />} />
        </Routes>
      </NuqsTestingAdapter>
    </MemoryRouter>,
  );

const settle = () => act(async () => new Promise((done) => setTimeout(done, 20)));

const button = (name: string) =>
  [...document.querySelectorAll('button')].find(
    (each) => each.textContent === name || each.getAttribute('aria-label') === name,
  );

describe('a score campaign’s page', () => {
  it('shows where the campaign earns, and saves its rules with it', async () => {
    await page();
    await settle();
    await click(tab('Where it earns'));

    const text = document.body.textContent ?? '';

    expect(text).toContain('Won');
    expect(text).toContain('Lost');
    expect(text).toContain('Orders of Front till earn it.');

    await click(tab('Campaign'));
    await typeInto(document.querySelector<HTMLInputElement>('input[name="title"]'), 'Points+');
    await click(button('Save'));
    await settle();

    expect(sent).toEqual([
      expect.objectContaining({
        id: 'camp-1',
        title: 'Points+',
        dealRules: [
          {
            id: 'rule-1',
            reach: 'specific_stages',
            boardId: 'board-1',
            pipelineId: 'pipe-1',
            earnProbability: null,
            earnStageIds: ['won'],
            refundProbability: null,
            refundStageIds: ['lost'],
          },
        ],
      }),
    ]);
  });

  it('previews the earning table as it is being edited', async () => {
    await page();
    await settle();
    await click(tab('Earning table'));
    await typeInto(document.querySelector<HTMLInputElement>('input[name="rows.0.all"]'), '20');
    await settle();

    expect(previewed.at(-1)).toContain('"programId":"program-1"');
    expect(previewed.at(-1)).toContain('"values":{"all":20}');
  });

  it('asks a new rule for its board, pipeline and stages before saving', async () => {
    await page();
    await settle();
    await click(tab('Where it earns'));
    await click(button('Add stages'));
    await click(button('Save'));
    await settle();

    const text = document.body.textContent ?? '';

    expect(text).toContain('Pick a board');
    expect(text).toContain('Pick a pipeline');
    expect(text).toContain('Pick where deals earn');
    expect(tab('Where it earns')?.textContent).toContain('Needs a fix');
    expect(sent).toEqual([]);
  });

  it('earns at the programme’s point value until it is given its own money per point', async () => {
    await page();
    await settle();
    await click(tab('Earning table'));

    const field = document.querySelector<HTMLInputElement>('input[name="moneyPerPoint"]');

    expect(field?.placeholder).toBe('1');

    await typeInto(field, '25');
    await click(button('Save'));
    await settle();

    expect(sent).toEqual([expect.objectContaining({ moneyPerPoint: 25_00 })]);
  });

  it('saves no rule once the last is removed, and says deals earn nothing', async () => {
    await page();
    await settle();
    await click(tab('Where it earns'));
    await click(button('Remove rule'));

    expect(document.body.textContent).toContain('Deals earn nothing from this campaign yet.');

    await click(button('Save'));
    await settle();

    expect(sent).toEqual([expect.objectContaining({ dealRules: [] })]);
  });
});
