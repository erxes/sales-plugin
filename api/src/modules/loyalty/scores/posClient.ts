import { randomUUID } from 'node:crypto';
import { pointsToCenti } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import type { z } from 'zod';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { pos } from '#/db/schema/pos.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import type { PosLoyaltyAccount } from '#/modules/pos/client/contract.ts';
import type { PosRef } from '#/modules/pos/client/config.ts';
import { pushedOrderId } from '#/modules/pos/pos.service.ts';
import { found } from '#/modules/shared.ts';
import type { Owner } from '../schemas.ts';
import { liveWallet, pointsFor, salesWallets, tierName } from '../wallets.ts';
import { type EarnRequest, prepareEarn, previewEarn } from './earn.ts';
import { paymentWallet } from './pointPayments.ts';
import { posPurchase } from './purchases.ts';
import { paidOn, spendLimit } from './recordPoints.ts';
import type {
  PosEarnPreview,
  PosEarnPreviewAnswer,
  PosSpendCheck,
  PosSpendCheckAnswer,
  PosSpendLimit,
  SpendLimit,
} from './schemas.ts';

// What a POS till asks of loyalty while taking an order: the buyer's points in core, how much of
// the order a wallet's payment type may pay, and whether a payment it is about to take may.

/** The buyer's account in core: each wallet's balance, pending points, tier and what expires soon. */
export const posOwnerSummary = async (
  { orgId }: PosRef,
  owner: Owner,
): Promise<z.input<typeof PosLoyaltyAccount>> => {
  const [{ data }, wallets] = await Promise.all([
    core.forOrg(orgId).loyalty.balance(owner).catch(passCoreError('loyalty')),
    salesWallets(orgId),
  ]);

  const account = data.find((balance) => balance.accountId);

  if (!account?.accountStatus) return { account: null };

  return {
    account: {
      status: account.accountStatus,
      balances: data.map((balance) => {
        const wallet = wallets.find((candidate) => candidate.id === balance.walletId);

        return {
          walletId: balance.walletId,
          walletName: balance.walletName,
          balance: balance.available,
          pending: balance.pending,
          tierName: wallet ? tierName(wallet, balance.tier) : balance.tier,
          archived: wallet?.archived ?? false,
          expiringSoon: balance.expiringSoon,
          expiringAt: balance.expiringAt,
        };
      }),
    },
  };
};

/**
 * The till's sale as spending reads it: the wallet its POS's points payment type pays from, the
 * buyer, and what the order pays from it once pushed. A type that isn't one of the POS's is refused.
 */
const posSpending = async (tx: Tx, posId: string, input: z.infer<typeof PosSpendLimit>) => {
  const { paymentTypes } = found('POS')(
    await tx.select({ paymentTypes: pos.paymentTypes }).from(pos).where(eq(pos.id, posId)),
  );

  const walletId = paymentWallet(input.paymentType);

  if (!walletId || !paymentTypes.some((row) => row.walletId === walletId)) {
    throw new ORPCError('BAD_REQUEST', {
      message: `${input.paymentType} is not a points payment of this POS`,
    });
  }

  const owner = { ownerType: input.ownerType, ownerId: input.ownerId };
  const orderId = await pushedOrderId(tx, posId, input.orderClientId);

  const paid = orderId
    ? await paidOn(tx, { targetType: 'pos_order', targetId: orderId }, owner, walletId)
    : { points: 0, amount: 0 };

  return { walletId, owner, paid };
};

/** The wallet, the most the order may pay from it, and what paying `amount` costs. */
const spending = async ({ orgId, posId }: PosRef, input: z.infer<typeof PosSpendLimit>) => {
  const { walletId, owner, paid } = await withOrg(orgId, (tx) => posSpending(tx, posId, input));
  const wallet = liveWallet(await salesWallets(orgId), walletId, owner.ownerType);
  const limit = await spendLimit(orgId, wallet, owner, input.totalAmount, paid);

  return { wallet, limit };
};

/** The most the order may pay with the payment type's wallet, and the balance behind it. */
export const posSpendLimit = async (
  ref: PosRef,
  input: z.infer<typeof PosSpendLimit>,
): Promise<z.input<typeof SpendLimit>> => (await spending(ref, input)).limit;

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/**
 * The points a payment the till is about to take costs, or BAD_REQUEST saying why core would
 * refuse it once the order is pushed: the most the wallet's rules and the buyer's points allow,
 * and whole steps. Writes nothing.
 */
export const posSpendCheck = async (
  ref: PosRef,
  input: z.infer<typeof PosSpendCheck>,
): Promise<z.input<typeof PosSpendCheckAnswer>> => {
  const { wallet, limit } = await spending(ref, input);

  if (!input.amount) return { points: 0 };

  if (input.amount > limit.maxAmount) {
    throw refuse(
      limit.maxAmount > 0
        ? `Points can pay at most ${limit.maxAmount} of this order`
        : `Points can't pay for this order (${limit.blocked ?? 'empty'})`,
    );
  }

  const points = pointsFor(input.amount, wallet);
  const step = wallet.spendRules.step;

  if (step !== null && (pointsToCenti(points) ?? 0) % (pointsToCenti(step) ?? 1) !== 0) {
    throw refuse(`Points are spent in multiples of ${step}`);
  }

  return { points };
};

/** The POS's earning campaign, and the till's order once it was pushed. */
const earningOf = ({ orgId, posId }: PosRef, orderClientId: string | undefined) =>
  withOrg(orgId, async (tx) => {
    const [campaign] = await tx
      .select({ id: loyaltyScoreCampaigns.id, title: loyaltyScoreCampaigns.title })
      .from(pos)
      .innerJoin(loyaltyScoreCampaigns, eq(loyaltyScoreCampaigns.id, pos.earnCampaignId))
      .where(eq(pos.id, posId));

    return { campaign, orderId: await pushedOrderId(tx, posId, orderClientId) };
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
  const { campaign, orderId } = await earningOf(ref, input.orderClientId);

  if (!campaign) return { earn: null };

  const request: EarnRequest = {
    campaignId: campaign.id,
    owner: { ownerType: input.ownerType, ownerId: input.ownerId },
    purchase: posPurchase(input.lines, input.totalAmount, []),
    // A sale not pushed yet stands nowhere: an id nothing names stands in for it.
    target: { targetType: 'pos_order', targetId: orderId ?? randomUUID() },
  };

  try {
    const prepared = await prepareEarn(ref.orgId, request);
    const { points, skips } = await previewEarn(ref.orgId, request, prepared);
    const base = { campaignTitle: campaign.title, walletName: prepared.wallet.name };

    return { earn: { ...base, points, skips, error: null } };
  } catch (error) {
    if (!(error instanceof ORPCError) || error.status >= 500) throw error;

    return {
      earn: {
        campaignTitle: campaign.title,
        walletName: '',
        points: null,
        skips: [],
        error: error.message,
      },
    };
  }
};
