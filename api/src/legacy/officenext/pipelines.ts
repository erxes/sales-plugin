import { z } from 'zod';
import {
  type boards,
  type labels,
  type pipelines,
  PROBABILITIES,
  stageColor,
  type stages,
  VISIBILITIES,
} from '#/db/schema/pipelines.ts';
import {
  Bool,
  type Context,
  type Converted,
  firstTime,
  Id,
  Ids,
  IMPORTER,
  invalid,
  JsonList,
  mapIds,
  Num,
  paymentTypesOf,
  Text,
  When,
} from './common.ts';

/**
 * Old boards, pipelines, stages and labels of deals, purchases and growth hacks. Purchases and
 * growth hacks become deals: their pipelines go on one board each (`CARD_BOARDS`).
 */

export const CARD_TYPES = ['deal', 'purchase', 'growthHack'] as const;

export type CardType = (typeof CARD_TYPES)[number];

/** Boards the import makes: one per old card type that isn't a deal, and homes for orphans. */
export const CARD_BOARDS = {
  purchase: { id: 'officenext-purchases', name: 'Purchases' },
  growthHack: { id: 'officenext-growth-hacks', name: 'Growth hacks' },
  noBoard: { id: 'officenext-no-board', name: 'Pipelines without a board' },
  noStage: { id: 'officenext-no-stage', name: 'Deals without a stage' },
} as const;

/** The pipeline and stage on the `noStage` board that deals with no stage go to. */
export const NO_STAGE = { pipelineId: 'officenext-no-stage', stageId: 'officenext-no-stage' };

const archivedAt = (status: string | null, ...times: (Date | null)[]) =>
  status === 'archived' ? (times.find((time) => time !== null) ?? new Date(0)) : null;

const LegacyBoard = z.object({
  id: Id,
  name: Text,
  status: Text,
  userId: Text,
  order: Num,
  createdAt: When,
  updatedAt: When,
});

export const convertBoard = (
  doc: unknown,
  context: Context,
): Converted<typeof boards.$inferInsert> => {
  const parsed = LegacyBoard.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const board = parsed.data;

  return {
    row: {
      id: board.id,
      orgId: context.orgId,
      name: board.name ?? 'Untitled board',
      order: Math.trunc(board.order ?? 0),
      archivedAt: archivedAt(board.status, board.updatedAt, board.createdAt),
      createdBy: board.userId ? context.mapId('user', board.userId) : IMPORTER,
      createdAt: firstTime(board.id, board.createdAt),
      updatedAt: firstTime(board.id, board.updatedAt, board.createdAt),
    },
  };
};

const LegacyPipeline = z.object({
  id: Id,
  name: Text,
  status: Text,
  visibility: Text,
  order: Num,
  memberIds: Ids,
  departmentIds: Ids,
  branchIds: Ids,
  watchedUserIds: Ids,
  bgColor: Text,
  isCheckUser: Bool,
  isCheckDepartment: Bool,
  excludeCheckUserIds: Ids,
  numberConfig: Text,
  numberSize: Num,
  lastNum: Text,
  initialCategoryIds: Ids,
  excludeCategoryIds: Ids,
  productIds: Ids,
  excludeProductIds: Ids,
  paymentTypes: JsonList,
  userId: Text,
  createdAt: When,
  updatedAt: When,
});

/** The counter at the end of an old `lastNum` (`2025_0122` → 122). */
const counterOf = (lastNum: string | null) => {
  const digits = lastNum?.match(/(\d+)$/)?.[1];

  return digits ? Math.min(Number(digits), 2_147_483_647) : 0;
};

/** Where a pipeline goes: its board, and the old board's name for merged boards. */
export interface PipelinePlace {
  boardId: string;
  boardName: string | null;
}

export const convertPipeline = (
  doc: unknown,
  context: Context,
  place: PipelinePlace,
): Converted<typeof pipelines.$inferInsert> => {
  const parsed = LegacyPipeline.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const pipeline = parsed.data;
  const visibility = pipeline.visibility ?? 'public';

  if (!VISIBILITIES.some((value) => value === visibility)) {
    return { skip: `unknown visibility ${visibility}` };
  }

  const name = pipeline.name ?? 'Untitled pipeline';

  return {
    row: {
      id: pipeline.id,
      orgId: context.orgId,
      boardId: place.boardId,
      name: place.boardName ? `${place.boardName} · ${name}` : name,
      order: Math.trunc(pipeline.order ?? 0),
      visibility: visibility === 'private' ? 'private' : 'public',
      memberIds: mapIds(context, 'user', pipeline.memberIds),
      departmentIds: mapIds(context, 'unit', pipeline.departmentIds),
      branchIds: mapIds(context, 'unit', pipeline.branchIds),
      watcherIds: mapIds(context, 'user', pipeline.watchedUserIds),
      bgColor: pipeline.bgColor,
      onlyOwnDeals: pipeline.isCheckUser,
      onlyTeamDeals: pipeline.isCheckDepartment,
      seeAllUserIds: mapIds(context, 'user', pipeline.excludeCheckUserIds),
      numberFormat: pipeline.numberConfig,
      numberSize: Math.max(0, Math.trunc(pipeline.numberSize ?? 0)),
      lastNumber: counterOf(pipeline.lastNum),
      productCategoryIds: mapIds(context, 'product_category', pipeline.initialCategoryIds),
      excludeCategoryIds: mapIds(context, 'product_category', pipeline.excludeCategoryIds),
      productIds: mapIds(context, 'product', pipeline.productIds),
      excludeProductIds: mapIds(context, 'product', pipeline.excludeProductIds),
      paymentTypes: paymentTypesOf(pipeline.paymentTypes),
      archivedAt: archivedAt(pipeline.status, pipeline.updatedAt, pipeline.createdAt),
      createdBy: pipeline.userId ? context.mapId('user', pipeline.userId) : IMPORTER,
      createdAt: firstTime(pipeline.id, pipeline.createdAt),
      updatedAt: firstTime(pipeline.id, pipeline.updatedAt, pipeline.createdAt),
    },
  };
};

/** Old probabilities; tasks' and tickets' `Done` and `Resolved` end as won. A missing one is 10%. */
const PROBABILITY: Record<string, (typeof PROBABILITIES)[number]> = {
  ...Object.fromEntries(
    PROBABILITIES.filter((value) => /^\d+$/.test(value)).map((value) => [`${value}%`, value]),
  ),
  Won: 'won',
  Done: 'won',
  Resolved: 'won',
  Lost: 'lost',
};

const LegacyStage = z.object({
  id: Id,
  pipelineId: Text,
  name: Text,
  order: Num,
  probability: Text,
  status: Text,
  visibility: Text,
  memberIds: Ids,
  departmentIds: Ids,
  canMoveMemberIds: Ids,
  canEditMemberIds: Ids,
  code: Text,
  age: Num,
  defaultTick: Bool,
  userId: Text,
  createdAt: When,
  updatedAt: When,
});

export const convertStage = (
  doc: unknown,
  context: Context,
): Converted<typeof stages.$inferInsert> => {
  const parsed = LegacyStage.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const stage = parsed.data;

  if (!stage.pipelineId) return { skip: 'no pipeline' };

  const probability = stage.probability === null ? '10' : PROBABILITY[stage.probability];

  if (!probability) return { skip: `unknown probability ${stage.probability}` };

  const order = Math.trunc(stage.order ?? 0);

  return {
    row: {
      id: stage.id,
      orgId: context.orgId,
      pipelineId: stage.pipelineId,
      name: stage.name ?? 'Untitled stage',
      order,
      probability,
      color: stageColor(probability, order),
      visibility: stage.visibility === 'private' ? 'private' : 'public',
      memberIds: mapIds(context, 'user', stage.memberIds),
      departmentIds: mapIds(context, 'unit', stage.departmentIds),
      canMoveMemberIds: mapIds(context, 'user', stage.canMoveMemberIds),
      canEditMemberIds: mapIds(context, 'user', stage.canEditMemberIds),
      code: stage.code,
      age: stage.age === null ? null : Math.trunc(stage.age),
      defaultTick: stage.defaultTick,
      archivedAt: archivedAt(stage.status, stage.updatedAt, stage.createdAt),
      createdBy: stage.userId ? context.mapId('user', stage.userId) : IMPORTER,
      createdAt: firstTime(stage.id, stage.createdAt),
      updatedAt: firstTime(stage.id, stage.updatedAt, stage.createdAt),
    },
  };
};

const LegacyLabel = z.object({
  id: Id,
  pipelineId: Text,
  name: Text,
  colorCode: Text,
  createdBy: Text,
  createdAt: When,
});

export const convertLabel = (
  doc: unknown,
  context: Context,
): Converted<typeof labels.$inferInsert> => {
  const parsed = LegacyLabel.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const label = parsed.data;

  if (!label.pipelineId) return { skip: 'no pipeline' };

  if (!label.name) return { skip: 'no name' };

  return {
    row: {
      id: label.id,
      orgId: context.orgId,
      pipelineId: label.pipelineId,
      name: label.name,
      color: label.colorCode ?? '#64748b',
      createdBy: label.createdBy ? context.mapId('user', label.createdBy) : IMPORTER,
      createdAt: firstTime(label.id, label.createdAt),
    },
  };
};

/** The key `sales_labels` holds unique within a pipeline. */
export const labelKey = (label: { pipelineId: string; name: string; color: string }) =>
  `${label.pipelineId}\n${label.name.toLowerCase()}\n${label.color}`;
