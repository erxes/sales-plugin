import { describe, expect, it } from 'vite-plus/test';
import { now } from '~/test/deal.ts';
import type { EarnRow, ScoreCampaign } from '@/loyalty/scores/labels.ts';
import {
  blankRow,
  campaignDraftOf,
  campaignInputOf,
  earnTableOf,
} from '@/loyalty/scores/settings/campaignDraft.ts';

// A score campaign's form edits money in the currency's main unit and a row's values as one
// for every tier or one per tier; what it saves is what the API keeps.

const scope = { productIds: [], excludeProductIds: [], categoryIds: [], excludeCategoryIds: [] };

const row = (over: Partial<EarnRow>): EarnRow => ({
  key: 'base',
  name: 'Base',
  kind: 'base',
  valueType: 'percent',
  values: {},
  cap: null,
  conditions: {
    minAmount: null,
    maxAmount: null,
    firstPurchase: false,
    sources: [],
    products: null,
  },
  ...over,
});

const campaign: ScoreCampaign = {
  id: 'camp-1',
  title: 'Points',
  description: 'Every sale earns',
  order: 3,
  status: 'draft',
  programId: 'program-1',
  moneyPerPoint: 10_00,
  earnSegmentId: 'view-vip',
  earnTable: {
    amountSource: 'total',
    rounding: 'floor',
    rows: [
      row({ values: { all: 10 } }),
      row({
        key: 'gold',
        name: 'Gold',
        kind: 'bonus',
        valueType: 'fixed',
        values: { none: 1, gold: 5 },
        cap: 50,
        conditions: {
          minAmount: 1_000_00,
          maxAmount: 20_000_00,
          firstPurchase: true,
          sources: ['deal'],
          products: { ...scope, productIds: ['p-1'] },
        },
      }),
    ],
  },
  restrictions: { ...scope, categoryIds: ['c-1'] },
  discountCheck: true,
  createdBy: 'user-1',
  updatedBy: null,
  createdAt: now,
  updatedAt: now,
  programName: 'Points',
  dealRules: [],
  posNames: [],
};

describe('a score campaign’s draft', () => {
  it('starts a new campaign active, first, with one base row', () => {
    expect(campaignDraftOf(undefined, 'MNT')).toEqual({
      title: '',
      description: '',
      status: 'active',
      order: 0,
      programId: null,
      moneyPerPoint: null,
      earnSegmentId: null,
      amountSource: 'paid',
      rounding: 'floor',
      rows: [blankRow('base')],
      scope,
      discountCheck: false,
      rules: [],
    });
  });

  it('gives a base row a percent and a bonus row a fixed amount', () => {
    expect(blankRow('base').valueType).toBe('percent');
    expect(blankRow('bonus').valueType).toBe('fixed');
  });

  it('reads a saved campaign, its money in the main unit', () => {
    const draft = campaignDraftOf(campaign, 'MNT');

    expect(draft).toMatchObject({
      title: 'Points',
      description: 'Every sale earns',
      status: 'draft',
      order: 3,
      programId: 'program-1',
      moneyPerPoint: 10,
      earnSegmentId: 'view-vip',
      amountSource: 'total',
      rounding: 'floor',
      scope: campaign.restrictions,
      discountCheck: true,
    });
    expect(draft.rows[0]).toMatchObject({ sameForAll: true, all: 10, byTier: {} });
    expect(draft.rows[1]).toMatchObject({
      sameForAll: false,
      all: null,
      byTier: { none: 1, gold: 5 },
      cap: 50,
      minAmount: 1000,
      maxAmount: 20000,
      firstPurchase: true,
      sources: ['deal'],
      scope: { ...scope, productIds: ['p-1'] },
    });
  });

  it('reads a row with no values as the same for every tier', () => {
    const draft = campaignDraftOf(
      { ...campaign, earnTable: { ...campaign.earnTable, rows: [row({})] } },
      'MNT',
    );

    expect(draft.rows[0]).toMatchObject({ sameForAll: true, all: null, byTier: {}, scope });
  });

  it('saves what it read unchanged', () => {
    const input = campaignInputOf(campaignDraftOf(campaign, 'MNT'), 'MNT');

    expect(input).toEqual({
      title: 'Points',
      description: 'Every sale earns',
      status: 'draft',
      order: 3,
      programId: 'program-1',
      moneyPerPoint: 10_00,
      earnSegmentId: 'view-vip',
      earnTable: campaign.earnTable,
      restrictions: campaign.restrictions,
      discountCheck: true,
      dealRules: [],
    });
  });

  it('drops blank tiers, a base row’s cap and an empty product scope', () => {
    const draft = campaignDraftOf(undefined, 'MNT');

    draft.rows = [
      { ...blankRow('base'), cap: 9, all: null },
      { ...blankRow('bonus'), sameForAll: false, all: 4, byTier: { none: null, gold: 2 } },
    ];

    expect(earnTableOf(draft, 'MNT').rows).toMatchObject([
      { values: {}, cap: null, conditions: { products: null, minAmount: null } },
      { values: { gold: 2 }, cap: null },
    ]);
  });

  it('saves a blank order as first, no programme as empty and no money per point as the programme’s', () => {
    const draft = { ...campaignDraftOf(undefined, 'MNT'), order: null };

    expect(campaignInputOf(draft, 'MNT')).toMatchObject({
      order: 0,
      programId: '',
      moneyPerPoint: null,
    });
  });
});
