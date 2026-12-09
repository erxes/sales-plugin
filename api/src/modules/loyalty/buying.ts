import type { PluginJobDelivery } from '@erxes/core-contract';
import { enqueueJob, passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { coupons } from '#/db/schema/coupons.ts';
import { vouchers } from '#/db/schema/vouchers.ts';
import { LOYALTY_REFUND_JOB } from '#/loyalty-manifest.ts';
import { logger } from '#/logger.ts';
import { Id } from '#/modules/shared.ts';
import { PointOwner } from './schemas.ts';
import { refusalOf } from './scores/standing.ts';

// Vouchers and coupon codes bought with points. Core spends the points first, keyed by what is
// bought, so a refusal gives nothing; then sales gives it, under the id the spend named. A gift
// that fails gives the points back, and so does a job queued before the spend, once it finds the
// gift was never made (the purchase stopped between the two).

const Bought = PointOwner.extend({
  targetType: z.enum(['voucher', 'coupon']),
  targetId: Id,
  /** What the spend says in core's history. */
  note: z.string().trim().min(1).max(500),
});

export type Bought = z.infer<typeof Bought>;

/** How long a purchase may take before its job checks the gift was made. */
const CHECK_AFTER_MS = 10 * 60_000;

/** The spend's key: what it bought. */
const spendKey = (bought: Bought) => `${bought.targetType}:${bought.targetId}:buy`;

/** Whether the gift was made: the code, or the voucher. */
const given = (orgId: string, bought: Bought) =>
  withOrg(orgId, async (tx) => {
    const table = bought.targetType === 'coupon' ? coupons : vouchers;

    const [row] = await tx
      .select({ id: table.id })
      .from(table)
      .where(eq(table.id, bought.targetId));

    return Boolean(row);
  });

/**
 * Gives back the points of a gift never made; nothing once it was. Keyed by the spend, so running
 * it again moves nothing; a spend core never took has nothing to give back.
 */
export const refundBought = async (orgId: string, bought: Bought) => {
  if (await given(orgId, bought)) return;

  await core
    .forOrg(orgId)
    .loyalty.reverse({
      reverses: spendKey(bought),
      dedupeKey: `${spendKey(bought)}:back`,
      note: bought.note,
    })
    .catch((error: unknown) => {
      if (error instanceof ORPCError && error.status === 404) return;

      return passCoreError('loyalty')(error);
    });
};

/** In a transaction: the job that gives the points back if the gift is never made. */
const queueRefund = (tx: Tx, orgId: string, bought: Bought, runAt: Date) =>
  enqueueJob(tx, { orgId, name: LOYALTY_REFUND_JOB, payload: { ...bought }, runAt });

/** Gives the points back now; core out of reach leaves it to the job queued with the purchase. */
const refundQuietly = (orgId: string, bought: Bought) =>
  refundBought(orgId, bought).catch((error: unknown) => {
    logger.error(
      { err: error, orgId, ...bought },
      'points of a failed purchase not given back yet',
    );
  });

/**
 * Spends `points` of the programme on what `bought` names, then gives it (`give`, with the
 * spend's entry). Core refusing the points gives nothing; a gift that fails gives them back.
 */
export const buyWithPoints = async <T>(
  orgId: string,
  purchase: { bought: Bought; programId: string; points: number },
  give: (entryId: string) => Promise<T>,
) => {
  const { bought, programId, points } = purchase;

  // If this never finishes, the job finds nothing given and gives the points back.
  await withOrg(orgId, (tx) =>
    queueRefund(tx, orgId, bought, new Date(Date.now() + CHECK_AFTER_MS)),
  );

  const { entry } = await core
    .forOrg(orgId)
    .loyalty.spend({
      programId,
      ownerType: bought.ownerType,
      ownerId: bought.ownerId,
      points,
      dedupeKey: spendKey(bought),
      targetType: bought.targetType,
      targetId: bought.targetId,
      note: bought.note,
    })
    .catch(passCoreError('loyalty'))
    .catch((error: unknown) => {
      throw refusalOf(error);
    });

  try {
    return await give(entry.id);
  } catch (error) {
    await refundQuietly(orgId, bought);

    throw error;
  }
};

/** `loyalty.refund`: gives back the points of a gift never made; core out of reach retries it. */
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
