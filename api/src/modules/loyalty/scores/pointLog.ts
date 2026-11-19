import { FilterParam } from '@erxes/plugin-sdk/filter';
import { and, eq, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { loyaltyEntries } from '#/db/schema/loyalty.ts';
import { boards, pipelines, stages } from '#/db/schema/pipelines.ts';
import { pos, posOrders } from '#/db/schema/pos.ts';
import { config } from '#/config.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';

// The points deals and POS orders moved, read where they are: each entry with the record it
// was for and the fields its sums group by. A recalculated purchase (a reversal and its
// replacement) counts apart from what was first given, so the kinds add up to the net.

const POINT_SOURCES = ['deal', 'pos_order'] as const;

export type PointSource = (typeof POINT_SOURCES)[number];

/** What an entry is to the points pages; `recalculated` in a filter means either of its two. */
export const POINT_KINDS = ['earned', 'spent', 'refunded', 'recalculated', 'other'] as const;

export const TIMELINE_INTERVALS = ['day', 'week', 'month'] as const;

export type TimelineInterval = (typeof TIMELINE_INTERVALS)[number];

const isTimeZone = (value: string) => {
  try {
    return new Intl.DateTimeFormat('en-US', { timeZone: value }).resolvedOptions().timeZone !== '';
  } catch {
    return false;
  }
};

/** The asker's time zone; none: the one loyalty's periods are cut in. */
export const TimeZone = z
  .string()
  .max(64)
  .refine(isTimeZone, 'Not a time zone')
  .default(config.timeZone);

/** One period of a timeline, keyed as the timeline keys it: `2026-11-19`, `2026-W47`, `2026-11`. */
export const Period = z.object({
  interval: z.enum(TIMELINE_INTERVALS),
  timezone: TimeZone,
  key: z.string().max(20),
});

const FORMATS: Record<TimelineInterval, string> = {
  day: 'YYYY-MM-DD',
  week: 'IYYY-"W"IW',
  month: 'YYYY-MM',
};

/** The period an entry falls in, where the asker is. */
export const bucketOf = (
  createdAt: SQL | typeof loyaltyEntries.createdAt,
  interval: TimelineInterval,
  timezone: string,
) => sql<string>`to_char(${createdAt} at time zone ${timezone}, ${FORMATS[interval]})`;

const recalculatedKind = (action: SQL) =>
  sql`case ${action} when 'add' then 'recalculated_earned' when 'subtract' then 'recalculated_spent' else 'other' end`;

/**
 * The entry's kind. A reversal recalculates what it reverses; a replacement is named by the
 * reversal before it, on the same record.
 */
const kindOf = sql<string>`case
  when ${loyaltyEntries.replacedByEntryId} is not null then ${recalculatedKind(
    sql`(select source.action from ${loyaltyEntries} as source where source.id = ${loyaltyEntries.sourceEntryId})`,
  )}
  when exists (
    select 1 from ${loyaltyEntries} as reversal
    where reversal.target_type = ${loyaltyEntries.targetType}
      and reversal.target_id = ${loyaltyEntries.targetId}
      and reversal.replaced_by_entry_id = ${loyaltyEntries.id}
  ) then ${recalculatedKind(sql`${loyaltyEntries.action}`)}
  when ${loyaltyEntries.action} = 'add' then 'earned'
  when ${loyaltyEntries.action} = 'subtract' then 'spent'
  when ${loyaltyEntries.action} = 'refund' then 'refunded'
  else 'other'
end`;

const entryFields = {
  entryId: loyaltyEntries.id,
  walletId: loyaltyEntries.walletId,
  campaignId: loyaltyEntries.campaignId,
  ownerType: loyaltyEntries.ownerType,
  ownerId: loyaltyEntries.ownerId,
  action: loyaltyEntries.action,
  points: loyaltyEntries.points,
  description: loyaltyEntries.description,
  createdAt: loyaltyEntries.createdAt,
  createdBy: loyaltyEntries.createdBy,
  targetId: sql<string>`${loyaltyEntries.targetId}`.as('target_id'),
  kind: kindOf.as('kind'),
};

const text = (value: SQL) => sql<string | null>`${value}`;

const dealSource = (tx: Tx) =>
  tx
    .select({
      ...entryFields,
      targetName: sql<string>`${deals.name}`.as('target_name'),
      targetNumber: text(sql`${deals.number}`).as('target_number'),
      groupId: text(sql`${pipelines.id}`).as('group_id'),
      groupName: text(sql`${pipelines.name}`).as('group_name'),
      parentId: text(sql`${boards.id}`).as('parent_id'),
      parentName: text(sql`${boards.name}`).as('parent_name'),
      stageId: text(sql`${stages.id}`).as('stage_id'),
      stageName: text(sql`${stages.name}`).as('stage_name'),
      people: sql<string[]>`${deals.assignedUserIds}`.as('people'),
      branchIds: sql<string[]>`${deals.branchIds}`.as('branch_ids'),
    })
    .from(loyaltyEntries)
    .innerJoin(
      deals,
      and(eq(loyaltyEntries.targetType, 'deal'), eq(deals.id, loyaltyEntries.targetId)),
    )
    .innerJoin(stages, eq(stages.id, deals.stageId))
    .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
    .innerJoin(boards, eq(boards.id, pipelines.boardId));

const orderSource = (tx: Tx) =>
  tx
    .select({
      ...entryFields,
      targetName: sql<string>`'POS #' || ${posOrders.number}`.as('target_name'),
      targetNumber: text(sql`${posOrders.number}`).as('target_number'),
      groupId: text(sql`${pos.id}`).as('group_id'),
      groupName: text(sql`${pos.name}`).as('group_name'),
      parentId: text(sql`null::text`).as('parent_id'),
      parentName: text(sql`null::text`).as('parent_name'),
      stageId: text(sql`null::text`).as('stage_id'),
      stageName: text(sql`null::text`).as('stage_name'),
      people: sql<string[]>`array_remove(array[${posOrders.userId}], null)`.as('people'),
      branchIds: sql<string[]>`array_remove(array[${posOrders.branchId}], null)`.as('branch_ids'),
    })
    .from(loyaltyEntries)
    .innerJoin(
      posOrders,
      and(eq(loyaltyEntries.targetType, 'pos_order'), eq(posOrders.id, loyaltyEntries.targetId)),
    )
    .innerJoin(pos, eq(pos.id, posOrders.posId));

/** The source's entries as one table to read from. */
const pointsOf = (tx: Tx, source: PointSource) =>
  tx.$with('points').as(source === 'deal' ? dealSource(tx) : orderSource(tx));

export type Points = ReturnType<typeof pointsOf>;

/** What the points pages' filter bar narrows by. */
const pointFields = (points: Points): ListFields => ({
  'subject.walletId': { expr: points.walletId, type: 'select' },
  'subject.campaignId': { expr: points.campaignId, type: 'select' },
  'subject.action': { expr: points.action, type: 'select' },
  'subject.ownerType': { expr: points.ownerType, type: 'select' },
  'subject.ownerId': { expr: points.ownerId, type: 'select' },
  'subject.createdAt': { expr: points.createdAt, type: 'date' },
  'subject.points': { expr: points.points, type: 'number' },
  'subject.createdBy': { expr: points.createdBy, type: 'select' },
  /** A deal's pipeline, an order's POS. */
  'subject.groupId': { expr: sql`${points.groupId}`, type: 'select' },
  /** A deal's board. */
  'subject.parentId': { expr: sql`${points.parentId}`, type: 'select' },
  'subject.stageId': { expr: sql`${points.stageId}`, type: 'select' },
  /** A deal's assignees, an order's cashier. */
  'subject.people': { expr: sql`${points.people}`, type: 'select', array: true },
  'subject.branchIds': { expr: sql`${points.branchIds}`, type: 'select', array: true, teams: true },
});

/** One kind, as the pages drill into it. */
export const kindIs = (points: Points, kind: (typeof POINT_KINDS)[number]) =>
  kind === 'recalculated'
    ? sql`${points.kind} like 'recalculated_%'`
    : sql`${points.kind} = ${kind}`;

/** A sum as a number, zero over nothing; only the rows `where` keeps. */
export const sumOf = (value: SQL, where?: SQL) =>
  where
    ? sql<number>`coalesce(sum(${value}) filter (where ${where}), 0)::float8`
    : sql<number>`coalesce(sum(${value}), 0)::float8`;

/** What the rows moved of each kind, and their net. */
export const kindSums = (points: Points) => {
  const of = (kind: string) => sumOf(sql`${points.points}`, sql`${points.kind} = ${kind}`);

  return {
    earned: of('earned'),
    spent: of('spent'),
    refunded: of('refunded'),
    other: of('other'),
    recalculatedEarned: of('recalculated_earned'),
    recalculatedSpent: of('recalculated_spent'),
    net: sumOf(sql`${points.points}`),
  };
};

/** Which records' points, and the filter bar's conditions on them. */
export const Scope = z.object({ source: z.enum(POINT_SOURCES), filter: FilterParam.optional() });

export const scoped = (tx: Tx, scope: z.infer<typeof Scope>, me: string) => {
  const points = pointsOf(tx, scope.source);

  return { points, where: compileListFilter(pointFields(points), scope.filter, me) };
};
