import { eq } from 'drizzle-orm';
import { TIMELINES } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/core-functions.ts';
import { pos, posOrderIds, posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { LOYALTY_EVENTS } from '#/loyalty-manifest.ts';
import type { Settlement } from './settlements.ts';

// Points a till took for a sale that never reached sales go back once `TILL_HOLD_MS` passes. The
// buyer's timeline, the order's (once it arrives) and the POS's admins hear of it: a sale pushed
// later takes the points again, and one the buyer can no longer pay shows the refusal.

/** The till's order: its POS and its id on the till, given or pushed. */
const tillOf = async (tx: Tx, orderId: string) => {
  const [given] = await tx
    .select({ posId: posOrderIds.posId, clientId: posOrderIds.clientId })
    .from(posOrderIds)
    .where(eq(posOrderIds.id, orderId));

  const [pushed] = given
    ? []
    : await tx
        .select({ posId: posOrders.posId, clientId: posOrders.clientId })
        .from(posOrders)
        .where(eq(posOrders.id, orderId));

  const till = given ?? pushed;

  if (!till) return null;

  const [found] = await tx
    .select({ name: pos.name, adminIds: pos.adminIds })
    .from(pos)
    .where(eq(pos.id, till.posId));

  return { ...till, posName: found?.name ?? '', adminIds: found?.adminIds ?? [] };
};

/** In the restate: the points the key held went back; says so where staff look. */
export const tillPointsReturned = async (tx: Tx, orgId: string, row: Settlement) => {
  const returned = row.points;
  const till = await tillOf(tx, row.targetId);
  const facts = { orgId, ...till, orderId: row.targetId, walletId: row.walletId, returned };

  logger.warn(facts, 'points a till took went back: its sale never reached sales');

  const summary = `${String(returned)} points a till of ${till?.posName ?? 'a POS'} took went back: its sale never reached sales`;

  await publishEvent(tx, {
    type: LOYALTY_EVENTS.tillPointsReturned,
    payload: {
      orderId: row.targetId,
      posId: till?.posId ?? null,
      clientId: till?.clientId ?? null,
      walletId: row.walletId,
      points: returned,
      amount: row.amount,
    },
    ...(row.ownerType !== 'user' && { subjectType: row.ownerType, subjectId: row.ownerId }),
    summary,
    entityType: TIMELINES.posOrder,
    entityId: row.targetId,
    ...(till && {
      link: `/sales/pos/${till.posId}/orders`,
      notify: {
        userIds: till.adminIds,
        title: 'Points of a till sale went back',
        body: `${summary}. Pushed later, the sale takes them again.`,
        link: `/sales/pos/${till.posId}/orders`,
      },
    }),
    dedupeKey: `loyalty.till_points_returned:${row.id}:${row.wantedAt?.toISOString() ?? ''}`,
  });
};
