import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, asc, type Column, eq, inArray, notInArray, type SQL, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { boards, pipelines, stages } from '#/db/schema/pipelines.ts';
import { loyaltyDealRules } from '#/db/schema/scores.ts';
import { columnsOf } from '#/modules/shared.ts';
import type { PointsRuleInput, TierRuleInput } from './schemas.ts';

// Saving rules: each keeps only what its reach uses, names a board, pipeline and stages that are
// there, and reaches a place no other rule of its kind does, since only one of them would count.

type RuleValues = Pick<
  typeof loyaltyDealRules.$inferSelect,
  | 'reach'
  | 'boardId'
  | 'pipelineId'
  | 'earnProbability'
  | 'earnStageIds'
  | 'refundProbability'
  | 'refundStageIds'
  | 'campaignId'
  | 'programId'
  | 'bands'
  | 'onlyUpgrade'
> & { id?: string };

type Place = Pick<
  PointsRuleInput,
  'reach' | 'boardId' | 'pipelineId' | 'earnProbability' | 'earnStageIds'
>;

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** Where the rule reaches, without what its reach doesn't use. */
const placeOf = (rule: Place) => {
  const specific = rule.reach === 'specific_stages';

  return {
    reach: rule.reach,
    boardId: rule.reach === 'every_board' ? null : rule.boardId,
    pipelineId: specific ? rule.pipelineId : null,
    earnProbability: specific ? null : rule.earnProbability,
    earnStageIds: specific ? rule.earnStageIds : [],
  };
};

/** A campaign's points rule as saved. */
export const pointsRuleValues = (campaignId: string, rule: PointsRuleInput): RuleValues => {
  const specific = rule.reach === 'specific_stages';

  return {
    id: rule.id,
    ...placeOf(rule),
    refundProbability: specific ? null : rule.refundProbability,
    refundStageIds: specific ? rule.refundStageIds : [],
    campaignId,
    programId: null,
    bands: [],
    onlyUpgrade: false,
  };
};

/** A tier rule as saved. */
export const tierRuleValues = (rule: TierRuleInput): RuleValues => ({
  id: rule.id,
  ...placeOf(rule),
  refundProbability: null,
  refundStageIds: [],
  campaignId: null,
  programId: rule.programId,
  bands: rule.bands,
  onlyUpgrade: rule.onlyUpgrade,
});

const placeKey = (rule: RuleValues) => `${rule.reach}:${rule.boardId}:${rule.pipelineId}`;

/** A rule names its board and pipeline and where it earns; no stage earns and gives back. */
const assertPlace = (rule: RuleValues) => {
  const specific = rule.reach === 'specific_stages';

  if (rule.reach !== 'every_board' && !rule.boardId) throw refuse('Choose the rule’s board');

  if (specific && !rule.pipelineId) throw refuse('Choose the rule’s pipeline');

  if (specific ? !rule.earnStageIds.length : !rule.earnProbability) {
    throw refuse('Choose where deals earn');
  }

  const overlaps = specific
    ? rule.earnStageIds.some((id) => rule.refundStageIds.includes(id))
    : rule.earnProbability === rule.refundProbability;

  if (overlaps) throw refuse('A stage can’t both earn and give points back');
};

/** The boards, pipelines and stages the rules name are there, and belong together. */
const assertPlacesExist = async (tx: Tx, rules: RuleValues[]) => {
  const boardIds = [...new Set(rules.flatMap((rule) => (rule.boardId ? [rule.boardId] : [])))];

  const pipelineIds = [
    ...new Set(rules.flatMap((rule) => (rule.pipelineId ? [rule.pipelineId] : []))),
  ];

  const stageIds = [
    ...new Set(rules.flatMap((rule) => [...rule.earnStageIds, ...rule.refundStageIds])),
  ];

  const [knownBoards, knownPipelines, knownStages] = await Promise.all([
    boardIds.length
      ? tx.select({ id: boards.id }).from(boards).where(inArray(boards.id, boardIds))
      : [],
    pipelineIds.length
      ? tx
          .select({ id: pipelines.id, boardId: pipelines.boardId })
          .from(pipelines)
          .where(inArray(pipelines.id, pipelineIds))
      : [],
    stageIds.length
      ? tx
          .select({ id: stages.id, pipelineId: stages.pipelineId })
          .from(stages)
          .where(inArray(stages.id, stageIds))
      : [],
  ]);

  if (knownBoards.length < boardIds.length) throw refuse('No such board');

  const boardOf = new Map(knownPipelines.map((pipeline) => [pipeline.id, pipeline.boardId]));
  const pipelineOf = new Map(knownStages.map((stage) => [stage.id, stage.pipelineId]));

  for (const rule of rules) {
    if (rule.pipelineId && boardOf.get(rule.pipelineId) !== rule.boardId) {
      throw refuse('Choose a pipeline of the rule’s board');
    }

    const named = [...rule.earnStageIds, ...rule.refundStageIds];

    if (named.some((id) => pipelineOf.get(id) !== rule.pipelineId)) {
      throw refuse('Choose stages of the rule’s pipeline');
    }
  }
};

/** Why the rules can't be saved together: each on its own, then where they reach. */
const assertPlaces = async (tx: Tx, rules: RuleValues[]) => {
  for (const rule of rules) assertPlace(rule);

  if (new Set(rules.map(placeKey)).size < rules.length) {
    throw refuse('Two rules reach the same place; keep one of them');
  }

  await assertPlacesExist(tx, rules);
};

const stageNames = (ids: Column) =>
  sql<
    string[]
  >`array(select ${stages.name} from ${stages} where ${stages.id} = any(${ids}) order by ${stages.order})`;

/** The rules `scope` picks, oldest first, with the names of where they reach. */
export const rulesWhere = (tx: Tx, scope?: SQL) =>
  tx
    .select({
      ...columnsOf(loyaltyDealRules),
      boardName: boards.name,
      pipelineName: pipelines.name,
      earnStageNames: stageNames(loyaltyDealRules.earnStageIds),
      refundStageNames: stageNames(loyaltyDealRules.refundStageIds),
    })
    .from(loyaltyDealRules)
    .leftJoin(boards, eq(boards.id, loyaltyDealRules.boardId))
    .leftJoin(pipelines, eq(pipelines.id, loyaltyDealRules.pipelineId))
    .where(scope)
    .orderBy(asc(loyaltyDealRules.createdAt), asc(loyaltyDealRules.id));

/**
 * Replaces the rules `scope` picks with these. A rule naming a saved one of the scope keeps its
 * id and place in the order; any other is new.
 */
export const replaceRules = async (
  tx: Tx,
  member: PluginMember,
  scope: SQL,
  rules: RuleValues[],
) => {
  await assertPlaces(tx, rules);

  const saved = new Set(
    (await tx.select({ id: loyaltyDealRules.id }).from(loyaltyDealRules).where(scope)).map(
      (rule) => rule.id,
    ),
  );

  const kept = rules.flatMap(({ id, ...rule }) => (id && saved.has(id) ? [{ id, rule }] : []));
  const added = rules.filter((rule) => !rule.id || !saved.has(rule.id));

  await tx.delete(loyaltyDealRules).where(
    and(
      scope,
      kept.length
        ? notInArray(
            loyaltyDealRules.id,
            kept.map(({ id }) => id),
          )
        : undefined,
    ),
  );

  await Promise.all(
    kept.map(({ id, rule }) =>
      tx
        .update(loyaltyDealRules)
        .set({ ...rule, updatedBy: member.userId })
        .where(eq(loyaltyDealRules.id, id)),
    ),
  );

  if (added.length) {
    await tx.insert(loyaltyDealRules).values(
      added.map((rule) => ({
        ...rule,
        id: undefined,
        orgId: member.orgId,
        createdBy: member.userId,
        updatedBy: member.userId,
      })),
    );
  }
};
