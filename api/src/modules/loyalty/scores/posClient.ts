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
import { lockOrder, pushedOrderId, tillOrderId } from '#/modules/pos/pos.service.ts';
import { found } from '#/modules/shared.ts';
import type { Owner } from '../schemas.ts';
import { liveWallet, pointsPaying, salesWallets, tierName } from '../wallets.ts';
import { type EarnRequest, prepareEarn, previewEarn } from './earn.ts';
import { paymentWallet } from './pointPayments.ts';
import { posPurchase } from './purchases.ts';
import { paidOn, spendLimit } from './recordPoints.ts';
import type {
  PosEarnPreview,
  PosEarnPreviewAnswer,
  PosSpend,
  PosSpendAnswer,
  PosSpendLimit,
  SpendLimit,
} from './schemas.ts';
import { lease, type SettleKey, settleKey, underRecordLock } from './settlements.ts';

// What a POS till asks of loyalty while taking an order: the buyer's points in core, how much of
// the order a wallet's payment type may pay, and the points of a payment it takes.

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
 * buyer (the kept one, once core merged it away), and what the order pays from it once pushed. A
 * type that isn't one of the POS's is refused.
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

  const owner = {
    ownerType: input.ownerType,
    ownerId: await keptContactId(tx, input.ownerType, input.ownerId),
  };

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

/**
 * Takes the points of a payment the till is taking, in core, now: the order's key is settled to
 * all it pays from the wallet, under the id the order has or will take in sales and the order's
 * lock, as a restate does, and leased until the push saves the order paid. What the till took
 * before keeps its price; only the change is priced (`pointsPaying`). Two tills can't take the
 * same points; core refusing answers the till why, and out of reach, points can't pay. The till
 * gives them back by paying 0; left unpushed, they stay taken for `TILL_HOLD_MS`.
 */
export const posSpend = async (
  ref: PosRef,
  input: z.infer<typeof PosSpend>,
): Promise<z.input<typeof PosSpendAnswer>> => {
  const { walletId, owner, orderId } = await withOrg(ref.orgId, async (tx) => {
    await lockOrder(tx, ref.posId, input.orderClientId);

    const paying = await posSpending(tx, ref.posId, input);

    return { ...paying, orderId: await tillOrderId(tx, ref, input.orderClientId) };
  });

  const wallet = liveWallet(await salesWallets(ref.orgId), walletId, owner.ownerType);
  const target = { targetType: 'pos_order', targetId: orderId } as const;
  const key: SettleKey = { ...target, walletId, ...owner, direction: 'spend', ruleRef: '' };

  await withOrg(ref.orgId, (tx) => lease(tx, ref.orgId, [{ key, amount: input.amount }]));

  const { refused, points } = await underRecordLock(ref.orgId, target, async (tx) => {
    const wanted = pointsPaying(await paidOn(tx, target, owner, walletId), input.amount, wallet);

    const settled = await settleKey(tx, ref.orgId, key, {
      points: wanted,
      amount: input.amount,
      totalAmount: input.totalAmount,
    });

    return { refused: settled.refused, points: wanted };
  });

  if (refused) throw refused;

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
