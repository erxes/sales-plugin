import { and, count, desc, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { loyaltyEntries, OWNER_TYPES } from '#/db/schema/loyalty.ts';
import { reads } from '#/orpc.ts';
import { CountedCursorPage, Id } from '#/modules/shared.ts';
import { emptyKinds, insights, Kinds } from './pointInsights.ts';
import { dealLoyaltyProcedures } from './dealLoyalty.ts';
import { recordPointProcedures } from './recordPoints.ts';
import {
  bucketOf,
  kindIs,
  kindSums,
  Period,
  POINT_KINDS,
  Scope,
  scoped,
  TIMELINE_INTERVALS,
  TimeZone,
} from './pointLog.ts';
import { timelineKeys } from './timeline.ts';

// The deal and POS order points pages: what the records moved, as a list, its sums and a
// timeline. One filter narrows all three, and a sum opens to its entries (a kind, a period).

const view = permission('loyalty.view');

const PointRow = z.object({
  entryId: z.string(),
  walletId: z.string(),
  campaignId: z.string().nullable(),
  ownerType: z.enum(OWNER_TYPES),
  ownerId: z.string(),
  action: z.string(),
  kind: z.string(),
  points: z.number(),
  description: z.string().nullable(),
  createdAt: z.date(),
  createdBy: z.string().nullable(),
  targetId: z.string(),
  targetName: z.string(),
  targetNumber: z.string().nullable(),
  groupId: z.string().nullable(),
  groupName: z.string().nullable(),
  parentName: z.string().nullable(),
  stageName: z.string().nullable(),
});

/** The entries, newest first; a kind or a period narrows them to one sum. */
const list = reads(view)
  .route({
    summary: 'List points deals or POS orders moved, newest first, by kind, period, filter, paged',
  })
  .input(
    Scope.extend({
      kind: z.enum(POINT_KINDS).optional(),
      period: Period.optional(),
      cursor: Id.optional(),
      limit: z.int().min(1).max(100).default(30),
    }),
  )
  .output(CountedCursorPage(PointRow))
  .handler(async ({ input, context: { tx, member } }) => {
    const { points, where } = scoped(tx, input, member.userId);

    const narrowed = and(
      where,
      input.kind ? kindIs(points, input.kind) : undefined,
      input.period
        ? sql`${bucketOf(sql`${points.createdAt}`, input.period.interval, input.period.timezone)} = ${input.period.key}`
        : undefined,
    );

    const after = input.cursor
      ? sql`(${points.createdAt}, ${points.entryId}) < (select created_at, id from ${loyaltyEntries} where id = ${input.cursor})`
      : undefined;

    const rows = await tx
      .with(points)
      .select({
        entryId: points.entryId,
        walletId: points.walletId,
        campaignId: points.campaignId,
        ownerType: points.ownerType,
        ownerId: points.ownerId,
        action: points.action,
        kind: points.kind,
        points: points.points,
        description: points.description,
        createdAt: points.createdAt,
        createdBy: points.createdBy,
        targetId: points.targetId,
        targetName: points.targetName,
        targetNumber: points.targetNumber,
        groupId: points.groupId,
        groupName: points.groupName,
        parentName: points.parentName,
        stageName: points.stageName,
      })
      .from(points)
      .where(and(narrowed, after))
      .orderBy(desc(points.createdAt), desc(points.entryId))
      .limit(input.limit + 1);

    const [total] = await tx.with(points).select({ total: count() }).from(points).where(narrowed);

    const items = rows.slice(0, input.limit);

    return {
      items,
      nextCursor: rows.length > input.limit ? (items.at(-1)?.entryId ?? null) : null,
      totalCount: total?.total ?? 0,
    };
  });

/**
 * The points moved per period where the asker is, the last periods up to now. `cumulative`
 * starts from everything moved before the first period: the records' net, not a balance.
 */
const timeline = reads(view)
  .route({
    summary: 'Chart points deals or POS orders moved per day, week or month in an IANA time zone',
  })
  .input(Scope.extend({ interval: z.enum(TIMELINE_INTERVALS), timezone: TimeZone }))
  .output(
    z.object({
      interval: z.enum(TIMELINE_INTERVALS),
      buckets: z.array(Kinds.extend({ key: z.string(), cumulative: z.number() })),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const { points, where } = scoped(tx, input, member.userId);
    const keys = timelineKeys(input.interval, input.timezone);
    const first = keys[0] ?? '';
    const bucket = bucketOf(sql`${points.createdAt}`, input.interval, input.timezone);

    const rows = await tx
      .with(points)
      .select({ bucket, ...kindSums(points) })
      .from(points)
      .where(where)
      .groupBy(sql`1`);

    // The keys sort as text, so anything before the first is history.
    const opening = rows.filter((row) => row.bucket < first).reduce((sum, row) => sum + row.net, 0);

    const byKey = new Map(rows.map((row) => [row.bucket, row]));

    let running = opening;

    return {
      interval: input.interval,
      buckets: keys.map((key) => {
        const row = byKey.get(key);

        const line: Kinds = row
          ? {
              earned: row.earned,
              spent: row.spent,
              refunded: row.refunded,
              other: row.other,
              recalculatedEarned: row.recalculatedEarned,
              recalculatedSpent: row.recalculatedSpent,
              net: row.net,
            }
          : emptyKinds();

        running += line.net;

        return { key, ...line, cumulative: running };
      }),
    };
  });

export const loyaltyPointProcedures = {
  list,
  insights,
  timeline,
  ...recordPointProcedures,
  ...dealLoyaltyProcedures,
};
