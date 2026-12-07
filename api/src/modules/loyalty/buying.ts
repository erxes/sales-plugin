import type { PluginJobDelivery } from '@erxes/core-contract';
import { enqueueJob, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { PLUGIN } from '#/config.ts';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { coupons } from '#/db/schema/coupons.ts';
import { voucherUses, vouchers } from '#/db/schema/vouchers.ts';
import { LOYALTY_REFUND_JOB } from '#/loyalty-manifest.ts';
import { logger } from '#/logger.ts';
import { Id, mapInSequence } from '#/modules/shared.ts';
import { Owner } from './schemas.ts';

// Vouchers and coupon codes bought with points. Core spends the points first, keyed by what is
// bought, so a refusal gives nothing; then sales gives it, under the id the spend named. Points
// come back (`loyalty.refundSpend`) once what they bought is gone: a gift that failed, a voucher
// cancelled or deleted unused. A job checks that, so a crash between the spend and the gift
// gives the points back too.

const Bought = Owner.extend({
  targetType: z.enum(['voucher', 'coupon']),
  targetId: Id,
  /** What the refund says in core's history. */
  reason: z.string().trim().min(1).max(500),
});

export type Bought = z.infer<typeof Bought>;

/** How long a purchase may take before its job checks the gift was made. */
const CHECK_AFTER_MS = 10 * 60_000;

/** In a transaction: the job that gives the points back if what they bought is gone. */
export const queueRefund = (tx: Tx, orgId: string, bought: Bought, runAt?: Date) =>
  enqueueJob(tx, { orgId, name: LOYALTY_REFUND_JOB, payload: { ...bought }, runAt });

/**
 * The points bought something the owner keeps or had the use of: a code that was made, a voucher
 * not cancelled, or one some of whose units were used before it was cancelled. Only a purchase
 * that gave nothing is refunded.
 */
const gaveSomething = (orgId: string, bought: Bought) =>
  withOrg(orgId, async (tx) => {
    if (bought.targetType === 'coupon') {
      const [coupon] = await tx
        .select({ id: coupons.id })
        .from(coupons)
        .where(eq(coupons.id, bought.targetId));

      return Boolean(coupon);
    }

    const [voucher] = await tx
      .select({ status: vouchers.status, bonusUsed: vouchers.bonusUsed })
      .from(vouchers)
      .where(eq(vouchers.id, bought.targetId));

    if (!voucher) return false;

    if (voucher.status !== 'cancelled' || voucher.bonusUsed > 0) return true;

    const [use] = await tx
      .select({ id: voucherUses.id })
      .from(voucherUses)
      .where(eq(voucherUses.voucherId, bought.targetId))
      .limit(1);

    return Boolean(use);
  });

/**
 * Gives back what bought it once it gave nothing; nothing while the owner holds it or used part
 * of it. Each refund is keyed by the spend it gives back, so running it again moves nothing.
 */
export const refundBought = async (orgId: string, bought: Bought) => {
  if (await gaveSomething(orgId, bought)) return;

  const owner = { ownerType: bought.ownerType, ownerId: bought.ownerId };
  const loyalty = core.forOrg(orgId).loyalty;

  const { data } = await loyalty
    .entries({ ...owner, targetType: bought.targetType, targetId: bought.targetId, kind: 'spend' })
    .catch(passCoreError('loyalty'));

  await mapInSequence(
    data.filter((entry) => entry.source === PLUGIN),
    (entry) =>
      loyalty
        .refundSpend({
          walletId: entry.walletId,
          ...owner,
          entryId: entry.id,
          dedupeKey: `${bought.targetType}:${bought.targetId}:refund:${entry.id}`,
          reason: bought.reason,
        })
        .catch(passCoreError('loyalty')),
  );
};

/** Gives the points back now; core out of reach leaves it to the job queued with the purchase. */
const refundQuietly = (orgId: string, bought: Bought) =>
  refundBought(orgId, bought).catch((error: unknown) => {
    logger.error(
      { err: error, orgId, ...bought },
      'points of a failed purchase not given back yet',
    );
  });

/**
 * Spends `points` of the wallet on what `bought` names, then gives it (`give`, with the spend's
 * entry). Core refusing the points gives nothing; a gift that fails gives the points back.
 */
export const buyWithPoints = async <T>(
  orgId: string,
  purchase: { bought: Bought; walletId: string; points: number },
  give: (entryId: string) => Promise<T>,
) => {
  const { bought, walletId, points } = purchase;

  // If this never finishes, the job finds nothing bought and gives the points back.
  await withOrg(orgId, (tx) =>
    queueRefund(tx, orgId, bought, new Date(Date.now() + CHECK_AFTER_MS)),
  );

  const { entry } = await core
    .forOrg(orgId)
    .loyalty.spend({
      walletId,
      ownerType: bought.ownerType,
      ownerId: bought.ownerId,
      points,
      dedupeKey: `${bought.targetType}:${bought.targetId}:buy`,
      targetType: bought.targetType,
      targetId: bought.targetId,
      reason: bought.reason,
    })
    .catch(passCoreError('loyalty'));

  try {
    return await give(entry.id);
  } catch (error) {
    await refundQuietly(orgId, bought);

    throw error;
  }
};

/** `loyalty.refund`: gives back points whose purchase is gone; core out of reach retries it. */
export const runRefundJob = async (job: PluginJobDelivery) => {
  const bought = Bought.safeParse(job.payload);

  if (!bought.success) {
    logger.error({ jobId: job.jobId, payload: job.payload }, 'loyalty refund job payload invalid');

    return;
  }

  try {
    await refundBought(job.orgId, bought.data);
  } catch (error) {
    if (!(error instanceof ORPCError) || error.status >= 500) throw error;

    logger.error(
      { err: error, orgId: job.orgId, ...bought.data },
      'core refused a refund of points',
    );
  }
};
