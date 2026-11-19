import type { Client } from '@sales/api';
import type { Probability } from '~/lib/types.ts';
import type { DealRule } from '../labels.ts';

type RuleInput = Parameters<Client['loyaltyDealRules']['save']>[0]['rules'][number];

/** One rule as the form edits it. */
export type RuleDraft = {
  /** The saved rule's id; none for a new one. */
  ruleId?: string;
  /** Earns a campaign's points, or sets a wallet's tier by the deal's amount. */
  gives: 'points' | 'tier';
  reach: DealRule['reach'];
  boardId: string | null;
  pipelineId: string | null;
  earnProbability: Probability | null;
  earnStageIds: string[];
  refundProbability: Probability | null;
  refundStageIds: string[];
  campaignId: string | null;
  walletId: string | null;
  /** Amounts in the smallest unit. */
  bands: { tier: string; min?: number | null; max?: number | null }[];
  onlyUpgrade: boolean;
};

export type RulesDraft = { rules: RuleDraft[] };

export const blankRule = (gives: RuleDraft['gives']): RuleDraft => ({
  gives,
  reach: 'specific_stages',
  boardId: null,
  pipelineId: null,
  earnProbability: null,
  earnStageIds: [],
  refundProbability: null,
  refundStageIds: [],
  campaignId: null,
  walletId: null,
  bands: [],
  onlyUpgrade: false,
});

export const rulesDraftOf = (rules: DealRule[]): RulesDraft => ({
  rules: rules.map((rule) => ({
    ruleId: rule.id,
    gives: rule.walletId ? 'tier' : 'points',
    reach: rule.reach,
    boardId: rule.boardId,
    pipelineId: rule.pipelineId,
    earnProbability: rule.earnProbability,
    earnStageIds: rule.earnStageIds,
    refundProbability: rule.refundProbability,
    refundStageIds: rule.refundStageIds,
    campaignId: rule.campaignId,
    walletId: rule.walletId,
    bands: rule.bands,
    onlyUpgrade: rule.onlyUpgrade,
  })),
});

/** What the API takes: a rule keeps only what its kind and reach use. */
export const rulesInputOf = (draft: RulesDraft): RuleInput[] =>
  draft.rules.map((rule) => {
    const specific = rule.reach === 'specific_stages';
    const points = rule.gives === 'points';

    return {
      id: rule.ruleId,
      reach: rule.reach,
      boardId: rule.reach === 'every_board' ? null : rule.boardId,
      pipelineId: specific ? rule.pipelineId : null,
      earnProbability: specific ? null : rule.earnProbability,
      earnStageIds: specific ? rule.earnStageIds : [],
      refundProbability: points && !specific ? rule.refundProbability : null,
      refundStageIds: points && specific ? rule.refundStageIds : [],
      campaignId: points ? rule.campaignId : null,
      walletId: points ? null : rule.walletId,
      bands: points
        ? []
        : rule.bands.map((band) => ({
            tier: band.tier,
            min: band.min ?? null,
            max: band.max ?? null,
          })),
      onlyUpgrade: !points && rule.onlyUpgrade,
    };
  });
