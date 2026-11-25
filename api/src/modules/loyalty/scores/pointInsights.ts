import { and, countDistinct, desc, gt, type SQL, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { OWNER_TYPES, type OwnerType } from '#/db/schema/loyalty.ts';
import { reads } from '#/orpc.ts';
import { kindSums, type Points, Scope, scoped, sumOf } from './pointLog.ts';

// The sums behind the points pages' insights: per action, per group (a deal's pipeline, an
// order's POS), per record, person, branch and owner.

const view = permission('loyalty.view');

const TOP = 10;

export const Kinds = z.object({
  earned: z.number(),
  spent: z.number(),
  refunded: z.number(),
  other: z.number(),
  recalculatedEarned: z.number(),
  recalculatedSpent: z.number(),
  net: z.number(),
});

/** A person, branch or owner: what they earn and spend now, recalculations included. */
const Ranked = z.object({
  id: z.string(),
  ownerType: z.enum(OWNER_TYPES).nullable(),
  earned: z.number(),
  spent: z.number(),
  refunded: z.number(),
  net: z.number(),
});

/** What a group earns or spends now: its first earnings with what recalculations changed. */
const standingEarned = (points: Points) =>
  sql`${kindSums(points).earned} + ${kindSums(points).recalculatedEarned}`;

const standingSpent = (points: Points) =>
  sql`${kindSums(points).spent} + ${kindSums(points).recalculatedSpent}`;

/** The ten groups (by `id`) that earned or spent the most; spending is negative, so by its size. */
const ranked = (
  tx: Tx,
  points: Points,
  where: SQL | undefined,
  key: { id: SQL; ownerType?: SQL; from?: SQL },
  by: 'earned' | 'spent',
) => {
  const size = by === 'earned' ? standingEarned(points) : sql`-(${standingSpent(points)})`;

  return tx
    .with(points)
    .select({
      id: sql<string>`${key.id}`,
      ownerType: sql<OwnerType | null>`${key.ownerType ?? sql`null`}`,
      earned: sql<number>`${standingEarned(points)}`,
      spent: sql<number>`${standingSpent(points)}`,
      refunded: kindSums(points).refunded,
      net: kindSums(points).net,
    })
    .from(key.from ?? sql`${sql.identifier('points')}`)
    .where(where)
    .groupBy(sql`1, 2`)
    .having(gt(size, 0))
    .orderBy(desc(size))
    .limit(TOP);
};

/** The sums of the entries the filter keeps: per action, per group, per person, branch and owner. */
export const insights = reads(view)
  .route({
    summary: 'Sum the points deals or POS orders moved by action, group, person, branch and owner',
  })
  .input(Scope)
  .output(
    z.object({
      /** Per action, without recalculations. */
      totals: z.array(z.object({ action: z.string(), total: z.number(), count: z.number() })),
      summary: Kinds.extend({
        entryCount: z.number(),
        sourceCount: z.number(),
        ownerCount: z.number(),
      }),
      byGroup: z.array(
        Kinds.extend({
          id: z.string().nullable(),
          name: z.string().nullable(),
          parentName: z.string().nullable(),
        }),
      ),
      topSources: z.array(
        z.object({
          id: z.string(),
          name: z.string(),
          groupName: z.string().nullable(),
          earned: z.number(),
          net: z.number(),
        }),
      ),
      byPeople: z.array(Ranked),
      byBranch: z.array(Ranked),
      topEarners: z.array(Ranked),
      topSpenders: z.array(Ranked),
    }),
  )
  .handler(async ({ input, context: { tx, member } }) => {
    const { points, where } = scoped(tx, input, member.userId);
    const sums = kindSums(points);
    const owner = { id: sql`${points.ownerId}`, ownerType: sql`${points.ownerType}` };

    // One query at a time: the transaction holds one connection.
    const totals = await tx
      .with(points)
      .select({
        action: points.action,
        total: sumOf(sql`${points.points}`),
        count: sql<number>`count(*)::int`,
      })
      .from(points)
      .where(and(where, sql`${points.kind} not like 'recalculated_%'`))
      .groupBy(points.action);

    const [summary] = await tx
      .with(points)
      .select({
        ...sums,
        entryCount: sql<number>`count(*)::int`,
        sourceCount: countDistinct(points.targetId),
        ownerCount: sql<number>`count(distinct (${points.ownerType}, ${points.ownerId}))::int`,
      })
      .from(points)
      .where(where);

    const byGroup = await tx
      .with(points)
      .select({
        id: points.groupId,
        name: points.groupName,
        parentName: points.parentName,
        ...sums,
      })
      .from(points)
      .where(where)
      .groupBy(points.groupId, points.groupName, points.parentName)
      .orderBy(desc(sums.earned));

    const topSources = await tx
      .with(points)
      .select({
        id: points.targetId,
        name: points.targetName,
        groupName: points.groupName,
        earned: sql<number>`${standingEarned(points)}`,
        net: sums.net,
      })
      .from(points)
      .where(where)
      .groupBy(points.targetId, points.targetName, points.groupName)
      .having(gt(standingEarned(points), 0))
      .orderBy(desc(standingEarned(points)))
      .limit(TOP);

    return {
      totals,
      summary: summary ?? { ...emptyKinds(), entryCount: 0, sourceCount: 0, ownerCount: 0 },
      byGroup,
      topSources,
      byPeople: await ranked(tx, points, where, unnested(points, sql`${points.people}`), 'earned'),
      byBranch: await ranked(
        tx,
        points,
        where,
        unnested(points, sql`${points.branchIds}`),
        'earned',
      ),
      topEarners: await ranked(tx, points, where, owner, 'earned'),
      topSpenders: await ranked(tx, points, where, owner, 'spent'),
    };
  });

/** Each row once per id in `ids`: a deal with two assignees counts in full for each. */
const unnested = (points: Points, ids: SQL) => ({
  id: sql`unnested.id`,
  from: sql`${sql.identifier('points')}, unnest(${ids}) as unnested(id)`,
});

export const emptyKinds = () => ({
  earned: 0,
  spent: 0,
  refunded: 0,
  other: 0,
  recalculatedEarned: 0,
  recalculatedSpent: 0,
  net: 0,
});

export type Kinds = z.infer<typeof Kinds>;
