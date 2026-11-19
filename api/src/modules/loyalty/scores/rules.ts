import { ORPCError } from '@orpc/server';
import { asc, eq, inArray } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { boards, pipelines, PROBABILITIES, stages } from '#/db/schema/pipelines.ts';
import { DEAL_RULE_REACHES, loyaltyDealRules } from '#/db/schema/scores.ts';
import { reads, writes } from '#/orpc.ts';
import { columnsOf, Id, Ids } from '#/modules/shared.ts';
import { assertTierBands, campaignFor } from './campaigns.service.ts';

// Where deals earn a campaign's points and give them back, and where they set a wallet's tier
// by the purchase amount. A rule reaches every board's stages, one board's, or one pipeline's
// own; wider rules name stages by probability. For one campaign, or for the tier, only the
// narrowest rule reaching a stage counts.

export type DealRule = Omit<typeof loyaltyDealRules.$inferSelect, 'orgId'>;

/** Where a deal stands. */
export interface StagePlace {
  boardId: string;
  pipelineId: string;
  stageId: string;
  probability: string;
}

const SPECIFICITY: Record<DealRule['reach'], number> = {
  every_board: 0,
  every_pipeline: 1,
  specific_stages: 2,
};

const reaches = (rule: DealRule, place: StagePlace) => {
  switch (rule.reach) {
    case 'every_board':
      return true;
    case 'every_pipeline':
      return rule.boardId === place.boardId;
    case 'specific_stages':
      return rule.pipelineId === place.pipelineId;
  }
};

const covers = (
  rule: DealRule,
  place: StagePlace,
  stageIds: string[],
  probability: string | null,
) =>
  rule.reach === 'specific_stages'
    ? stageIds.includes(place.stageId)
    : probability !== null && probability === place.probability;

/** Per key, the narrowest rule reaching the place. */
const narrowest = (rules: DealRule[], place: StagePlace, keyOf: (rule: DealRule) => string) => {
  const governing = new Map<string, DealRule>();

  for (const rule of rules.filter((item) => reaches(item, place))) {
    const current = governing.get(keyOf(rule));

    if (!current || SPECIFICITY[rule.reach] > SPECIFICITY[current.reach]) {
      governing.set(keyOf(rule), rule);
    }
  }

  return [...governing.values()];
};

/** The campaigns a stage earns from, and whether it gives everything back. */
export const pointsAt = (rules: DealRule[], place: StagePlace) => {
  const chosen = narrowest(
    rules.filter((rule) => rule.campaignId),
    place,
    (rule) => rule.campaignId ?? '',
  );

  return {
    earns: chosen
      .filter((rule) => covers(rule, place, rule.earnStageIds, rule.earnProbability))
      .flatMap((rule) => (rule.campaignId ? [rule.campaignId] : [])),
    refunds: chosen.some((rule) =>
      covers(rule, place, rule.refundStageIds, rule.refundProbability),
    ),
  };
};

/** The one tier rule a stage sets: the narrowest reaching it, whichever wallet it names. */
export const tierAt = (rules: DealRule[], place: StagePlace) => {
  const [rule] = narrowest(
    rules.filter((item) => item.walletId),
    place,
    () => 'tier',
  );

  return rule && covers(rule, place, rule.earnStageIds, rule.earnProbability) ? rule : null;
};

const Probability = z.enum(PROBABILITIES);

const RuleInput = z.object({
  /** Kept when it names a saved rule; none: a new one. */
  id: Id.optional(),
  reach: z.enum(DEAL_RULE_REACHES),
  boardId: Id.nullable().default(null),
  pipelineId: Id.nullable().default(null),
  earnProbability: Probability.nullable().default(null),
  earnStageIds: Ids.default([]),
  refundProbability: Probability.nullable().default(null),
  refundStageIds: Ids.default([]),
  campaignId: Id.nullable().default(null),
  walletId: Id.nullable().default(null),
  bands: z
    .array(
      z.object({
        tier: z.string().min(1).max(64),
        min: z.number().min(0).nullable(),
        max: z.number().min(0).nullable(),
      }),
    )
    .max(50)
    .default([]),
  onlyUpgrade: z.boolean().default(false),
});

type RuleInput = z.infer<typeof RuleInput>;

const DealRuleRow = createSelectSchema(loyaltyDealRules, {
  bands: z.array(
    z.object({ tier: z.string(), min: z.number().nullish(), max: z.number().nullish() }),
  ),
}).omit({ orgId: true });

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** Why a rule can't be saved: what it gives, where it reaches and where it earns. */
const assertRule = async (tx: Tx, rule: RuleInput) => {
  if (Boolean(rule.campaignId) === Boolean(rule.walletId)) {
    throw refuse('A rule earns a campaign’s points or sets a wallet’s tier');
  }

  if (rule.campaignId) await campaignFor(tx, rule.campaignId);

  if (rule.walletId) await assertTierBands(tx, rule.walletId, rule.bands);

  const specific = rule.reach === 'specific_stages';

  if (rule.reach !== 'every_board' && !rule.boardId) throw refuse('Choose the rule’s board');

  if (specific && !rule.pipelineId) throw refuse('Choose the rule’s pipeline');

  if (specific ? !rule.earnStageIds.length : !rule.earnProbability) {
    throw refuse('Choose where deals earn');
  }

  const overlaps = specific
    ? rule.earnStageIds.some((id) => rule.refundStageIds.includes(id))
    : rule.earnProbability === rule.refundProbability;

  if (rule.campaignId && overlaps) throw refuse('A stage can’t both earn and give points back');
};

/** Every rule, oldest first. */
const list = reads(permission('loyalty.view'), permission('pipeline.manage'))
  .output(z.array(DealRuleRow))
  .handler(({ context: { tx } }) =>
    tx
      .select(columnsOf(loyaltyDealRules))
      .from(loyaltyDealRules)
      .orderBy(asc(loyaltyDealRules.createdAt)),
  );

/** Replaces the rules with these: rules left out go, rules with an id keep it. */
const save = writes(permission('loyalty_campaign.manage'))
  .input(z.object({ rules: z.array(RuleInput).max(200) }))
  .output(z.array(DealRuleRow))
  .handler(async ({ input, context: { tx, member } }) => {
    await Promise.all(input.rules.map((rule) => assertRule(tx, rule)));

    const boardIds = input.rules.flatMap((rule) => (rule.boardId ? [rule.boardId] : []));
    const pipelineIds = input.rules.flatMap((rule) => (rule.pipelineId ? [rule.pipelineId] : []));

    const [knownBoards, knownPipelines] = await Promise.all([
      boardIds.length
        ? tx.select({ id: boards.id }).from(boards).where(inArray(boards.id, boardIds))
        : [],
      pipelineIds.length
        ? tx.select({ id: pipelines.id }).from(pipelines).where(inArray(pipelines.id, pipelineIds))
        : [],
    ]);

    if (new Set(boardIds).size > knownBoards.length) throw refuse('No such board');

    if (new Set(pipelineIds).size > knownPipelines.length) throw refuse('No such pipeline');

    await tx.delete(loyaltyDealRules);

    if (input.rules.length) {
      await tx.insert(loyaltyDealRules).values(
        input.rules.map((rule) => ({
          ...rule,
          id: rule.id,
          orgId: member.orgId,
          createdBy: member.userId,
          updatedBy: member.userId,
        })),
      );
    }

    await audit(tx, member.userId, {
      action: 'loyalty_deal_rules.saved',
      targetType: 'loyalty_deal_rules',
      targetId: member.orgId,
      label: 'Deal loyalty rules',
      changes: { rules: input.rules.length },
    });

    return tx
      .select(columnsOf(loyaltyDealRules))
      .from(loyaltyDealRules)
      .orderBy(asc(loyaltyDealRules.createdAt));
  });

export const dealRuleProcedures = { list, save };

/** Every rule, for a deal's change to read once. */
export const dealRules = (tx: Tx) => tx.select(columnsOf(loyaltyDealRules)).from(loyaltyDealRules);

/** Where a stage is: its pipeline and board. */
export const placeOfStage = async (tx: Tx, stageId: string): Promise<StagePlace | null> => {
  const [place] = await tx
    .select({
      stageId: stages.id,
      probability: stages.probability,
      pipelineId: pipelines.id,
      boardId: pipelines.boardId,
    })
    .from(stages)
    .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
    .where(eq(stages.id, stageId));

  return place ?? null;
};
