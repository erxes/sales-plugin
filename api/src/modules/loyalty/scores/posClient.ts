import { randomUUID } from 'node:crypto';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { pos } from '#/db/schema/pos.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { keptContactId } from '#/modules/contacts/kept.ts';
import type { PosLoyaltyAccount } from '#/modules/pos/client/contract.ts';
import type { PosRef } from '#/modules/pos/client/config.ts';
import { pushedOrderId } from '#/modules/pos/pos.service.ts';
import { found } from '#/modules/shared.ts';
import { liveProgram, salesPrograms, tierName } from '../programs.ts';
import type { PointOwner } from '../schemas.ts';
import { type EarnRequest, prepareEarn, previewEarn } from './earn.ts';
import { balanceOf } from './paying.ts';
import { paymentProgram } from './pointPayments.ts';
import { posPurchase } from './purchases.ts';
import { paidOn, spendLimit } from './recordPoints.ts';
import { pointsPaying } from './restate.ts';
import type {
  PosEarnPreview,
  PosEarnPreviewAnswer,
  PosSpendCheck,
  PosSpendCheckAnswer,
  PosSpendLimit,
  SpendLimit,
} from './schemas.ts';

// What a POS till asks of loyalty while taking an order: the buyer's points in core, how much of
// the order a programme's payment type may pay, and whether a payment it is about to take may.
// Core takes the points once the paid order is pushed (`restate`). A till names the buyer it had
// when it took the sale: one core merged away since is the contact core kept, as the push reads.

/** The till's buyer as sales knows them now: the kept one, once core merged them away. */
const keptBuyer = async (tx: Tx, buyer: PointOwner): Promise<PointOwner> => ({
  ownerType: buyer.ownerType,
  ownerId: await keptContactId(tx, buyer.ownerType, buyer.ownerId),
});

/** The buyer's points in each of core's programmes that list sales: balance, tier, what expires next. */
export const posOwnerSummary = async (
  { orgId }: PosRef,
  buyer: PointOwner,
): Promise<z.input<typeof PosLoyaltyAccount>> => {
  const owner = await withOrg(orgId, (tx) => keptBuyer(tx, buyer));

  const [{ data }, programs] = await Promise.all([
    core.forOrg(orgId).loyalty.balance(owner).catch(passCoreError('loyalty')),
    salesPrograms(orgId),
  ]);

  return {
    balances: data.flatMap((balance) => {
      const program = programs.find((candidate) => candidate.id === balance.programId);

      return program
        ? [
            {
              programId: program.id,
              programName: program.name,
              balance: balance.balance,
              tierName: tierName(program, balance.tier),
              expiringSoon: balance.nextExpiry?.points ?? 0,
              expiringAt: balance.nextExpiry?.at ?? null,
            },
          ]
        : [];
    }),
  };
};

/**
 * The till's sale as spending reads it: the programme its POS's points payment type pays from,
 * the payment type, the buyer, and what the order pays from it once pushed. A type that isn't one
 * of the POS's is refused.
 */
const posSpending = async (tx: Tx, posId: string, input: z.infer<typeof PosSpendLimit>) => {
  const { paymentTypes } = found('POS')(
    await tx.select({ paymentTypes: pos.paymentTypes }).from(pos).where(eq(pos.id, posId)),
  );

  const programId = paymentProgram(input.paymentType);
  const type = paymentTypes.find((row) => programId !== null && row.programId === programId);

  if (!programId || !type) {
    throw new ORPCError('BAD_REQUEST', {
      message: `${input.paymentType} is not a points payment of this POS`,
    });
  }

  const owner = await keptBuyer(tx, input);
  const orderId = await pushedOrderId(tx, posId, input.orderClientId);

  const paid = orderId
    ? await paidOn(tx, { targetType: 'pos_order', targetId: orderId }, owner, programId)
    : { points: 0, amount: 0 };

  return { programId, type, owner, paid };
};

/** The programme, its payment type, the buyer and what the order pays from it already. */
const spending = async ({ orgId, posId }: PosRef, input: z.infer<typeof PosSpendLimit>) => {
  const read = await withOrg(orgId, (tx) => posSpending(tx, posId, input));
  const program = liveProgram(await salesPrograms(orgId), read.programId);

  return { ...read, program };
};

/** The most the order may pay with the payment type's programme, and the balance behind it. */
export const posSpendLimit = async (
  ref: PosRef,
  input: z.infer<typeof PosSpendLimit>,
): Promise<z.input<typeof SpendLimit>> => {
  const { program, owner, type, paid } = await spending(ref, input);

  return spendLimit(ref.orgId, program, owner, { totalAmount: input.totalAmount, type, paid });
};

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/**
 * The points a payment the till is about to take costs, or BAD_REQUEST with the rule it breaks or
 * the points it lacks: what the push asks core for, so a payment taken here is one core takes.
 * Writes nothing.
 */
export const posSpendCheck = async (
  ref: PosRef,
  input: z.infer<typeof PosSpendCheck>,
): Promise<z.input<typeof PosSpendCheckAnswer>> => {
  const { program, owner, type, paid } = await spending(ref, input);
  const points = pointsPaying(paid, input.amount, program) ?? paid.points;
  const more = points - paid.points;

  if (more <= 0) return { points };

  const title = type.title || program.name;

  if (type.maxShare && input.amount * 100 > input.totalAmount * type.maxShare) {
    throw refuse(`${title} pays at most ${String(type.maxShare)}% of a sale`);
  }

  const held = await balanceOf(ref.orgId, owner, program.id);

  if (type.minBalance && held + paid.points < type.minBalance) {
    throw refuse(`${title} pays once the balance reaches ${String(type.minBalance)} points`);
  }

  if (more > held) {
    throw refuse(
      `Not enough points: ${String(Math.max(0, held))} available, ${String(more)} needed`,
    );
  }

  return { points };
};

/** The POS's earning campaign, the buyer, and the till's order once it was pushed. */
const earningOf = ({ orgId, posId }: PosRef, input: z.infer<typeof PosEarnPreview>) =>
  withOrg(orgId, async (tx) => {
    const [campaign] = await tx
      .select({ id: loyaltyScoreCampaigns.id, title: loyaltyScoreCampaigns.title })
      .from(pos)
      .innerJoin(loyaltyScoreCampaigns, eq(loyaltyScoreCampaigns.id, pos.earnCampaignId))
      .where(eq(pos.id, posId));

    return {
      campaign,
      owner: await keptBuyer(tx, input),
      orderId: await pushedOrderId(tx, posId, input.orderClientId),
    };
  });

/**
 * What the till's sale earns its buyer under the POS's earning campaign, by the very evaluation
 * its restate runs once the sale is pushed paid; none when the POS earns nothing. A campaign that
 * can't earn for the buyer says why instead of failing.
 */
export const posEarnPreview = async (
  ref: PosRef,
  input: z.infer<typeof PosEarnPreview>,
): Promise<z.input<typeof PosEarnPreviewAnswer>> => {
  const { campaign, owner, orderId } = await earningOf(ref, input);

  if (!campaign) return { earn: null };

  const request: EarnRequest = {
    campaignId: campaign.id,
    owner,
    purchase: posPurchase(input.lines, input.totalAmount, []),
    // A sale not pushed yet stands nowhere: an id nothing names stands in for it.
    target: { targetType: 'pos_order', targetId: orderId ?? randomUUID() },
  };

  try {
    const prepared = await prepareEarn(ref.orgId, request);
    const { points, skips } = await previewEarn(ref.orgId, request, prepared);
    const base = { campaignTitle: campaign.title, programName: prepared.program.name };

    return { earn: { ...base, points, skips, error: null } };
  } catch (error) {
    if (!(error instanceof ORPCError) || error.status >= 500) throw error;

    return {
      earn: {
        campaignTitle: campaign.title,
        programName: '',
        points: null,
        skips: [],
        error: error.message,
      },
    };
  }
};
