import type { ProductScope } from '~/components/ScopeFields.tsx';
import { toMain, toSmallest } from '@/loyalty/restrictionsDraft.ts';
import type {
  EarnRow,
  PointSource,
  ScoreCampaign,
  ScoreCampaignInput,
} from '@/loyalty/scores/labels.ts';
import { pointsRulesOf, type RuleDraft, ruleDraftOf } from './dealRuleDraft.ts';

/** The column of owners without a tier, and the one that holds for every tier. */
export const NO_TIER = 'none';
const ALL_TIERS = 'all';

/** One earning row as the form edits it: money in the currency's main unit as typed. */
export type RowDraft = {
  key?: string;
  name: string;
  kind: EarnRow['kind'];
  valueType: EarnRow['valueType'];
  /** One value for every tier, or a value per tier (`none` and tier keys). */
  sameForAll: boolean;
  all: number | null;
  byTier: Record<string, number | null>;
  cap: number | null;
  minAmount: number | null;
  maxAmount: number | null;
  firstPurchase: boolean;
  sources: PointSource[];
  /** Limits the row to some products; empty: every product. */
  scope: Required<ProductScope>;
};

export type CampaignDraft = {
  title: string;
  description: string;
  status: ScoreCampaign['status'];
  order: number | null;
  programId: string | null;
  /** Every this much money (in the currency's main unit, as typed) is one point; null: a point's value. */
  moneyPerPoint: number | null;
  /** Only the members of this core segment earn; null: everyone. */
  earnSegmentId: string | null;
  amountSource: ScoreCampaign['earnTable']['amountSource'];
  rounding: ScoreCampaign['earnTable']['rounding'];
  rows: RowDraft[];
  scope: Required<ProductScope>;
  discountCheck: boolean;
  /** Where deals earn it. */
  rules: RuleDraft[];
};

/** The tab of the campaign's page each field is on. */
export const CAMPAIGN_FIELD_TABS: Record<
  keyof CampaignDraft,
  'campaign' | 'places' | 'earning' | 'restrictions'
> = {
  title: 'campaign',
  description: 'campaign',
  status: 'campaign',
  order: 'campaign',
  programId: 'campaign',
  moneyPerPoint: 'earning',
  earnSegmentId: 'campaign',
  rules: 'places',
  amountSource: 'earning',
  rounding: 'earning',
  rows: 'earning',
  scope: 'restrictions',
  discountCheck: 'restrictions',
};

const EMPTY_SCOPE = {
  productIds: [],
  excludeProductIds: [],
  categoryIds: [],
  excludeCategoryIds: [],
} satisfies Required<ProductScope>;

/** A new row of the kind, valued the same for every tier. */
export const blankRow = (kind: EarnRow['kind']): RowDraft => ({
  name: '',
  kind,
  valueType: kind === 'base' ? 'percent' : 'fixed',
  sameForAll: true,
  all: null,
  byTier: {},
  cap: null,
  minAmount: null,
  maxAmount: null,
  firstPurchase: false,
  sources: [],
  scope: EMPTY_SCOPE,
});

const rowDraftOf = (row: EarnRow, currency: string): RowDraft => {
  const all = row.values[ALL_TIERS];

  return {
    key: row.key,
    name: row.name,
    kind: row.kind,
    valueType: row.valueType,
    sameForAll: all !== undefined || !Object.keys(row.values).length,
    all: all ?? null,
    byTier: Object.fromEntries(
      Object.entries(row.values).filter(([column]) => column !== ALL_TIERS),
    ),
    cap: row.cap,
    minAmount: toMain(row.conditions.minAmount, currency),
    maxAmount: toMain(row.conditions.maxAmount, currency),
    firstPurchase: row.conditions.firstPurchase,
    sources: row.conditions.sources,
    scope: row.conditions.products ?? EMPTY_SCOPE,
  };
};

export const campaignDraftOf = (
  campaign: ScoreCampaign | undefined,
  currency: string,
): CampaignDraft => ({
  title: campaign?.title ?? '',
  description: campaign?.description ?? '',
  status: campaign?.status ?? 'active',
  order: campaign?.order ?? 0,
  programId: campaign?.programId ?? null,
  moneyPerPoint: toMain(campaign?.moneyPerPoint ?? null, currency),
  earnSegmentId: campaign?.earnSegmentId ?? null,
  amountSource: campaign?.earnTable.amountSource ?? 'paid',
  rounding: campaign?.earnTable.rounding ?? 'floor',
  rows: campaign?.earnTable.rows.map((row) => rowDraftOf(row, currency)) ?? [blankRow('base')],
  scope: campaign?.restrictions ?? EMPTY_SCOPE,
  discountCheck: campaign?.discountCheck ?? false,
  rules: campaign?.dealRules.map(ruleDraftOf) ?? [],
});

/** The values a row keeps: blanks are columns that earn nothing. */
const valuesOf = (row: RowDraft) =>
  row.sameForAll
    ? row.all === null
      ? {}
      : { [ALL_TIERS]: row.all }
    : Object.fromEntries(
        Object.entries(row.byTier).flatMap(([column, value]) =>
          value === null ? [] : [[column, value] as const],
        ),
      );

const hasScope = (scope: Required<ProductScope>) =>
  Object.values(scope).some((ids) => ids.length > 0);

export const earnTableOf = (draft: CampaignDraft, currency: string) => ({
  amountSource: draft.amountSource,
  rounding: draft.rounding,
  rows: draft.rows.map((row) => ({
    key: row.key,
    name: row.name,
    kind: row.kind,
    valueType: row.valueType,
    values: valuesOf(row),
    cap: row.kind === 'bonus' ? row.cap : null,
    conditions: {
      minAmount: toSmallest(row.minAmount, currency),
      maxAmount: toSmallest(row.maxAmount, currency),
      firstPurchase: row.firstPurchase,
      sources: row.sources,
      products: hasScope(row.scope) ? row.scope : null,
    },
  })),
});

export const campaignInputOf = (draft: CampaignDraft, currency: string): ScoreCampaignInput => ({
  title: draft.title,
  description: draft.description,
  status: draft.status,
  order: draft.order ?? 0,
  programId: draft.programId ?? '',
  moneyPerPoint: toSmallest(draft.moneyPerPoint, currency),
  earnSegmentId: draft.earnSegmentId,
  earnTable: earnTableOf(draft, currency),
  restrictions: draft.scope,
  discountCheck: draft.discountCheck,
  dealRules: pointsRulesOf(draft.rules),
});
