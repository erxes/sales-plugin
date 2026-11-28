import type { PluginJobDelivery } from '@erxes/core-contract';
import { enqueueJob } from '@erxes/plugin-sdk';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PAPA_SEND_JOB } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { papaDeliveries } from '#/db/schema/papa.ts';
import { pos, posOrders } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import { autoSendPlan, LOCAL } from './mapping.ts';
import { quoteDelivery, sendDelivery } from './send.ts';
import { updateDelivery } from './state.ts';

// A POS can send its paid delivery orders to Papa on its own (`deliveryConfig.papa.autoSend`).
// The push queues `papa.send` in its transaction; the job prices and sends once, and leaves
// what it could not do on the order for staff to finish by hand.

const Payload = z.object({ orderId: z.string() });

/**
 * Queues the automatic send of a paid delivery order, in the push's transaction, when its POS
 * sends on its own.
 */
export const queueAutoSend = async (tx: Tx, orgId: string, posId: string, orderId: string) => {
  const [till] = await tx
    .select({ deliveryConfig: pos.deliveryConfig })
    .from(pos)
    .where(eq(pos.id, posId));

  const papa = till?.deliveryConfig.papa;

  if (!papa?.enabled || !papa.autoSend) return;

  await enqueueJob(tx, {
    orgId,
    name: PAPA_SEND_JOB,
    payload: { orderId },
    dedupeKey: `papa.send:${orderId}`,
  });
};

/** Claims the order for the automatic send: its delivery is made here, once. */
const claim = (orgId: string, orderId: string) =>
  withOrg(orgId, async (tx) => {
    const [order] = await tx
      .select({ id: posOrders.id, posId: posOrders.posId, deliveryInfo: posOrders.deliveryInfo })
      .from(posOrders)
      .where(eq(posOrders.id, orderId));

    if (!order) return null;

    const [row] = await tx
      .insert(papaDeliveries)
      .values({ orgId, orderId, posId: order.posId, status: LOCAL.draft, autoSend: 'sending' })
      .onConflictDoNothing()
      .returning({ id: papaDeliveries.id });

    return row ? { rowId: row.id, info: order.deliveryInfo } : null;
  });

/**
 * `papa.send`: prices and sends the order. An order without an address, pin or phone is
 * skipped and a Papa refusal kept, both on the order's delivery; the job itself succeeds.
 */
export const runAutoSendJob = async (job: PluginJobDelivery) => {
  const payload = Payload.safeParse(job.payload);

  if (!payload.success) {
    logger.error({ jobId: job.jobId, payload: job.payload }, 'Papa send job payload invalid');

    return;
  }

  const { orderId } = payload.data;
  const claimed = await claim(job.orgId, orderId);

  if (!claimed) return;

  const plan = autoSendPlan(claimed.info);

  if (!plan.pin || !plan.phone || plan.missing.length) {
    await updateDelivery(job.orgId, claimed.rowId, {
      autoSend: 'skipped',
      autoSendMissing: plan.missing,
    });

    return;
  }

  try {
    await quoteDelivery(job.orgId, orderId, {
      address: plan.address,
      latitude: plan.pin.lat,
      longitude: plan.pin.lng,
    });

    await sendDelivery(job.orgId, orderId, { receiverPhone: plan.phone, note: plan.note }, null);
    await updateDelivery(job.orgId, claimed.rowId, { autoSend: 'sent' });
  } catch (error) {
    logger.warn({ err: error, orgId: job.orgId, orderId }, 'Papa delivery not sent on its own');

    await updateDelivery(job.orgId, claimed.rowId, {
      autoSend: 'failed',
      error: error instanceof Error ? error.message : String(error),
    });
  }
};
