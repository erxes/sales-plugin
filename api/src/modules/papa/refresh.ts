import type { PluginJobDelivery } from '@erxes/core-contract';
import { and, eq, gt, inArray, isNotNull, isNull, lt, or } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { papaDeliveries } from '#/db/schema/papa.ts';
import { logger } from '#/logger.ts';
import { inSequence } from '#/modules/shared.ts';
import { getOrder, shipping, shippingIdOf } from './api.ts';
import { askPapa, papaFor, settingsOf } from './connection.ts';
import { syncDeal } from './deal.ts';
import { fromPapaOrder, LIVE, SHIPPING } from './mapping.ts';
import { deliveryOf, sentOf, updateDelivery } from './state.ts';
import type { Papa } from './transport.ts';

// Papa can't call a plugin route yet, so erxes asks: a member's Refresh, and the `papa.refresh`
// job every few minutes for the deliveries Papa still works on.

/** A delivery older than this is left alone: Papa has long settled it. */
const MAX_AGE_MS = 3 * 24 * 60 * 60_000;

/** Asked again only after this, so a slow run never asks twice. */
const MIN_GAP_MS = 60_000;

/** At most this many per run; the rest wait for the next. */
const BATCH = 50;

/** Papa's latest on the order, with its shipping once a driver took it. */
const readPapa = async (papa: Papa, row: ReturnType<typeof sentOf>) => {
  const order = await getOrder(papa, row.papaOrderId);
  const fresh = fromPapaOrder(row, order, new Date());

  // The dynamic read doesn't document `cargo.shipping_id`; the regular one does.
  const shippingId =
    fresh.shippingId ??
    (SHIPPING.includes(fresh.status)
      ? await shippingIdOf(papa, row.papaOrderId, fresh.cargoId)
      : null);

  if (!shippingId) return { ...fresh, shippingId };

  const ship = await shipping(papa, shippingId);

  return {
    ...fresh,
    shippingId,
    endPincode: ship.end_pincode ?? null,
    hasPhotoProof: Boolean(ship.is_approve_image),
  };
};

/** Reads the order's Papa delivery again and moves its deal. */
export const refreshDelivery = async (orgId: string, orderId: string) => {
  const row = sentOf(await withOrg(orgId, (tx) => deliveryOf(tx, orderId)));
  const { papa } = await papaFor(orgId);
  const fresh = await askPapa(() => readPapa(papa, row));
  const saved = await updateDelivery(orgId, row.id, { ...fresh, error: null });

  await syncDeal(orgId, orderId);

  return saved;
};

/** The deliveries Papa still works on that were not asked about lately. */
const dueRows = (orgId: string) =>
  withOrg(orgId, (tx) =>
    tx
      .select({ orderId: papaDeliveries.orderId })
      .from(papaDeliveries)
      .where(
        and(
          isNotNull(papaDeliveries.papaOrderId),
          inArray(papaDeliveries.status, LIVE),
          gt(papaDeliveries.sentAt, new Date(Date.now() - MAX_AGE_MS)),
          or(
            isNull(papaDeliveries.checkedAt),
            lt(papaDeliveries.checkedAt, new Date(Date.now() - MIN_GAP_MS)),
          ),
        ),
      )
      .orderBy(papaDeliveries.checkedAt)
      .limit(BATCH),
  );

/**
 * `papa.refresh`: asks Papa about each delivery still under way, one at a time. A delivery Papa
 * can't answer for keeps why and waits for the next run; the job itself succeeds.
 */
export const runRefreshJob = async (job: PluginJobDelivery) => {
  const settings = await withOrg(job.orgId, settingsOf);

  if (!settings) return;

  await inSequence(await dueRows(job.orgId), ({ orderId }) =>
    refreshDelivery(job.orgId, orderId).catch(async (error: unknown) => {
      logger.warn({ err: error, orgId: job.orgId, orderId }, 'Papa delivery not refreshed');

      await withOrg(job.orgId, (tx) =>
        tx
          .update(papaDeliveries)
          .set({
            checkedAt: new Date(),
            error: error instanceof Error ? error.message : String(error),
          })
          .where(eq(papaDeliveries.orderId, orderId)),
      );
    }),
  );
};
