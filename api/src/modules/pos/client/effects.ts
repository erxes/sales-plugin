import { queueRestate } from '#/modules/loyalty/scores/jobs.ts';
import { releaseLeases } from '#/modules/loyalty/scores/settlements.ts';
import { EVENTS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent } from '#/db/core-functions.ts';
import { queuePosErkhet } from '#/modules/erkhet/hooks.ts';
import { queueLeadConversion } from '#/modules/leads/convert.ts';
import { queueAutoSend } from '#/modules/papa/autoSend.ts';
import { paidTotal } from '../schemas.ts';
import { orderEntity } from '../activity.ts';
import type { PosRef } from './config.ts';
import type { ClientOrder } from './schemas.ts';

/** The order as it was before this push; undefined when it is new. */
export type Before = { paidAt: Date | null; status: string } | undefined;

/** The customer or company the order is about, for its events. */
export const subjectOf = (order: ClientOrder) =>
  order.buyerId && (order.buyerType === 'customer' || order.buyerType === 'company')
    ? { subjectType: order.buyerType, subjectId: order.buyerId }
    : { subjectType: null, subjectId: null };

/** What this push did to the order: took it, paid it, returned it. */
const changesOf = (order: ClientOrder, before: Before) => ({
  created: !before,
  paid: Boolean(order.paidAt) && !before?.paidAt,
  returned: order.status === 'return' && before?.status !== 'return',
});

/**
 * Publishes what the push did and queues what follows from it, in the order's transaction: the
 * Erkhet document, the buyer's lead conversion, its loyalty points and the Papa send. The till issues the order's eBarimt receipts
 * and pushes them with it (`receipts.ts`). Returns what to send
 * once it commits.
 */
export const orderEffects = async (
  tx: Tx,
  ref: PosRef,
  saved: { id: string; number: string; totalAmount: number; currency: string },
  order: ClientOrder,
  before: Before,
) => {
  const changes = changesOf(order, before);
  const userId = order.userId ?? null;

  const payload = {
    orderId: saved.id,
    posId: ref.posId,
    number: saved.number,
    totalAmount: saved.totalAmount,
    currency: saved.currency,
  };

  const event = { payload, ...subjectOf(order), ...orderEntity(saved.id) };

  if (changes.created) {
    await publishEvent(tx, {
      ...event,
      type: EVENTS.posOrderCreated,
      summary: `POS order ${saved.number} taken`,
      dedupeKey: `pos_order.created:${saved.id}`,
    });
  }

  if (changes.paid) {
    await publishEvent(tx, {
      ...event,
      type: EVENTS.posOrderPaid,
      summary: `POS order ${saved.number} paid`,
      dedupeKey: `pos_order.paid:${saved.id}`,
    });

    if (order.buyerId) await queueLeadConversion(tx, { kind: 'pos_order', id: saved.id });

    // A paid delivery order goes to Papa when its POS sends on its own (`modules/papa`).
    if (order.type === 'delivery' && order.status !== 'return') {
      await queueAutoSend(tx, ref.orgId, ref.posId, saved.id);
    }
  }

  // What it paid with points and earns stands in core once it is paid; a return takes it back.
  // The points the till took while the cashier took the payment stand now: the restate owns them.
  if (changes.paid || changes.returned) {
    const target = { targetType: 'pos_order', targetId: saved.id } as const;

    if (changes.paid) await releaseLeases(tx, target);

    await queueRestate(tx, ref.orgId, target);
  }

  if (changes.returned) {
    // What went back to the buyer; a return refunds through returnInfo.
    const refund = order.returnInfo ? paidTotal({ mobileAmount: 0, ...order.returnInfo }) : 0;

    await publishEvent(tx, {
      ...event,
      payload: { ...payload, refundAmount: refund },
      type: EVENTS.posOrderReturned,
      summary: `POS order ${saved.number} returned`,
      dedupeKey: `pos_order.returned:${saved.id}`,
    });
  }

  // A sale goes out once paid, and comes back once a sale that was there is returned.
  const action =
    changes.returned && before
      ? 'return'
      : changes.paid && order.status !== 'return'
        ? 'put'
        : null;

  const converts = changes.paid && Boolean(order.buyerId);

  if (!action) return { erkhetLogId: null, converts };

  const erkhetLogId = await queuePosErkhet(
    tx,
    ref.posId,
    saved.id,
    action === 'put' ? 'paid' : 'returned',
    userId,
  );

  return { erkhetLogId, converts };
};
