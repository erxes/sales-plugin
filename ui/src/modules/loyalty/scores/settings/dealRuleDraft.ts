import type { Client } from '@sales/api';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import type { Probability } from '~/lib/types.ts';
import type { DealRule } from '@/loyalty/scores/labels.ts';

type PointsRuleInput = NonNullable<
  Parameters<Client['scoreCampaigns']['create']>[0]['dealRules']
>[number];

type TierRuleInput = Parameters<Client['loyaltyDealRules']['saveTiers']>[0]['rules'][number];

/** One rule as the form edits it: where it reaches and earns, and the tier a tier rule sets. */
export type RuleDraft = {
  /** The saved rule's id; none for a new one. */
  ruleId?: string;
  reach: DealRule['reach'];
  boardId: string | null;
  pipelineId: string | null;
  earnProbability: Probability | null;
  earnStageIds: string[];
  refundProbability: Probability | null;
  refundStageIds: string[];
  programId: string | null;
  /** Amounts in the smallest unit. */
  bands: { tier: string; min?: number | null; max?: number | null }[];
  onlyUpgrade: boolean;
};

export type RulesDraft = { rules: RuleDraft[] };

export const blankRule = (): RuleDraft => ({
  reach: 'specific_stages',
  boardId: null,
  pipelineId: null,
  earnProbability: null,
  earnStageIds: [],
  refundProbability: null,
  refundStageIds: [],
  programId: null,
  bands: [],
  onlyUpgrade: false,
});

export const ruleDraftOf = (rule: DealRule): RuleDraft => ({
  ruleId: rule.id,
  reach: rule.reach,
  boardId: rule.boardId,
  pipelineId: rule.pipelineId,
  earnProbability: rule.earnProbability,
  earnStageIds: rule.earnStageIds,
  refundProbability: rule.refundProbability,
  refundStageIds: rule.refundStageIds,
  programId: rule.programId,
  bands: rule.bands,
  onlyUpgrade: rule.onlyUpgrade,
});

const placeOf = (rule: RuleDraft) => ({
  id: rule.ruleId,
  reach: rule.reach,
  boardId: rule.boardId,
  pipelineId: rule.pipelineId,
  earnProbability: rule.earnProbability,
  earnStageIds: rule.earnStageIds,
});

/** A campaign's rules as the API takes them; it drops what a rule's reach doesn't use. */
export const pointsRulesOf = (rules: RuleDraft[]): PointsRuleInput[] =>
  rules.map((rule) => ({
    ...placeOf(rule),
    refundProbability: rule.refundProbability,
    refundStageIds: rule.refundStageIds,
  }));

export const tierRulesOf = (rules: RuleDraft[]): TierRuleInput[] =>
  rules.map((rule) => ({
    ...placeOf(rule),
    programId: rule.programId ?? '',
    bands: rule.bands.map((band) => ({
      tier: band.tier,
      min: band.min ?? null,
      max: band.max ?? null,
    })),
    onlyUpgrade: rule.onlyUpgrade,
  }));

/** What a rule needs before it saves: its board and pipeline, and where deals earn. */
export const useRuleSchema = (gives: 'points' | 'tier') => {
  const { t } = useTranslation('sales');

  return z
    .object({
      reach: z.string(),
      boardId: z.string().nullable(),
      pipelineId: z.string().nullable(),
      earnProbability: z.string().nullable(),
      earnStageIds: z.array(z.string()),
      programId: z.string().nullable(),
    })
    .superRefine((rule, context) => {
      const specific = rule.reach === 'specific_stages';

      const issue = (path: string, message: string) =>
        context.addIssue({ code: 'custom', path: [path], message });

      if (gives === 'tier' && !rule.programId) {
        issue('programId', t('program-needed', 'Pick a programme'));
      }

      if (rule.reach !== 'every_board' && !rule.boardId) {
        issue('boardId', t('rule-board-needed', 'Pick a board'));
      }

      if (specific && !rule.pipelineId) {
        issue('pipelineId', t('rule-pipeline-needed', 'Pick a pipeline'));
      }

      if (specific ? !rule.earnStageIds.length : !rule.earnProbability) {
        issue(
          specific ? 'earnStageIds' : 'earnProbability',
          t('rule-earn-needed', 'Pick where deals earn'),
        );
      }
    });
};
