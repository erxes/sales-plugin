import { ORPCError } from '@orpc/server';
import { and, desc, eq, ne, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';

// A stage's deals sort by `order`, then id. A deal placed between two others takes the
// midpoint; once two neighbours are too close for one, the stage is renumbered 1, 2, 3…
// One placement per stage at a time, so two never read the same neighbours.

/** Closer than this, the midpoint no longer separates two neighbours. */
const MIN_GAP = 1e-6;

const lockStage = (tx: Tx, stageId: string) =>
  tx.execute(
    sql`select pg_advisory_xact_lock(hashtextextended(${`sales.stage_order:${stageId}`}, 0))`,
  );

/** Numbers the stage's deals 1, 2, 3… in their current order. */
const renumber = (tx: Tx, stageId: string) =>
  tx.execute(sql`update ${deals} set "order" = ranked.place
    from (
      select id, row_number() over (order by "order", id) as place
      from ${deals} where ${deals.stageId} = ${stageId}
    ) ranked
    where ${deals.id} = ranked.id and ${deals.order} is distinct from ranked.place`);

const maxOrder = async (tx: Tx, stageId: string) => {
  const [row] = await tx
    .select({ order: sql<number>`coalesce(max(${deals.order}), 0)` })
    .from(deals)
    .where(eq(deals.stageId, stageId));

  return row?.order ?? 0;
};

/** Places a deal last in the stage. */
export const lastOrder = async (tx: Tx, stageId: string) => {
  await lockStage(tx, stageId);

  return (await maxOrder(tx, stageId)) + 1;
};

/** The deal `beforeId` and the one above it, leaving out the deal being placed. */
const neighbours = async (tx: Tx, stageId: string, dealId: string, beforeId: string) => {
  const [below] = await tx
    .select({ order: deals.order })
    .from(deals)
    .where(and(eq(deals.id, beforeId), eq(deals.stageId, stageId)));

  if (!below) {
    throw new ORPCError('BAD_REQUEST', {
      message: 'The deal to place it before is not in that stage',
    });
  }

  const [above] = await tx
    .select({ order: deals.order })
    .from(deals)
    .where(
      and(
        eq(deals.stageId, stageId),
        ne(deals.id, dealId),
        sql`(${deals.order}, ${deals.id}) < (${below.order}, ${beforeId})`,
      ),
    )
    .orderBy(desc(deals.order), desc(deals.id))
    .limit(1);

  return { below: below.order, above: above?.order ?? below.order - 1 };
};

/**
 * Where `dealId` goes in the stage: just before `beforeId`, or last without it. Renumbers the
 * stage first when the deals around the spot are too close to split.
 */
export const placeDeal = async (tx: Tx, stageId: string, dealId: string, beforeId?: string) => {
  if (!beforeId) return lastOrder(tx, stageId);

  if (beforeId === dealId) {
    throw new ORPCError('BAD_REQUEST', { message: 'A deal can’t go before itself' });
  }

  await lockStage(tx, stageId);

  const spot = await neighbours(tx, stageId, dealId, beforeId);

  const middle = (spot.above + spot.below) / 2;

  // Far from zero, doubles too close to split round the midpoint onto a neighbour.
  if (spot.below - spot.above >= MIN_GAP && middle > spot.above && middle < spot.below) {
    return middle;
  }

  await renumber(tx, stageId);

  const renumbered = await neighbours(tx, stageId, dealId, beforeId);

  return (renumbered.above + renumbered.below) / 2;
};
