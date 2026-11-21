import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { loyaltyDealRules } from '#/db/schema/scores.ts';
import { columnsOf } from '#/modules/shared.ts';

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
