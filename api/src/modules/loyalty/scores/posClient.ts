import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { withOrg } from '#/db/client.ts';
import { loyaltyWallets } from '#/db/schema/loyalty.ts';
import { pos } from '#/db/schema/pos.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import type { PosRef } from '#/modules/pos/client/config.ts';
import { pushedOrderId } from '#/modules/pos/pos.service.ts';
import { found } from '#/modules/shared.ts';
import { ownerAccount } from '../accounts.service.ts';
import { withBalances } from '../balances.ts';
import { Owner } from '../schemas.ts';
import { type EarnRequest, prepareEarn, previewEarn } from './earn.ts';
import { paymentWallet } from './pointPayments.ts';
import { posPurchase } from './purchases.ts';
import type { PosEarnPreview, PosEarnPreviewAnswer } from './schemas.ts';
import { spendLimit } from './spend.ts';

// What a POS till asks of loyalty while taking an order: the buyer's points, and how much of
// the order a wallet's payment type may pay.

/** The buyer's account with its balances, pending points, tiers and what expires soon. */
export const posOwnerSummary = ({ orgId }: PosRef, owner: Owner) =>
  withOrg(orgId, async (tx) => {
    const account = await ownerAccount(tx, owner);

    return { account: account ? await withBalances(tx, account) : null };
  });

export const PosSpendLimit = Owner.extend({
  /** A point payment type of this POS. */
  paymentType: z.string().trim().min(1).max(50),
  totalAmount: z.number().min(0).max(1e13),
  /** The order's id on the till, when it was pushed before: what it paid stays available. */
  orderClientId: z.string().trim().min(1).max(100).optional(),
});

/** The most the order may pay with the payment type's wallet, and the balance behind it. */
export const posSpendLimit = ({ orgId, posId }: PosRef, input: z.infer<typeof PosSpendLimit>) =>
  withOrg(orgId, async (tx) => {
    const { paymentTypes } = found('POS')(
      await tx.select({ paymentTypes: pos.paymentTypes }).from(pos).where(eq(pos.id, posId)),
    );

    const walletId = paymentWallet(input.paymentType);

    if (!walletId || !paymentTypes.some((row) => row.walletId === walletId)) {
      throw new ORPCError('BAD_REQUEST', {
        message: `${input.paymentType} is not a points payment of this POS`,
      });
    }

    const orderId = await pushedOrderId(tx, posId, input.orderClientId);

    return spendLimit(tx, {
      walletId,
      owner: { ownerType: input.ownerType, ownerId: input.ownerId },
      totalAmount: input.totalAmount,
      target: orderId ? { targetType: 'pos_order', targetId: orderId } : null,
    });
  });

/** The POS's earning campaign with its wallet's name, and the till's order once it was pushed. */
const earningOf = ({ orgId, posId }: PosRef, orderClientId: string | undefined) =>
  withOrg(orgId, async (tx) => {
    const [campaign] = await tx
      .select({
        id: loyaltyScoreCampaigns.id,
        title: loyaltyScoreCampaigns.title,
        walletName: loyaltyWallets.name,
      })
      .from(pos)
      .innerJoin(loyaltyScoreCampaigns, eq(loyaltyScoreCampaigns.id, pos.earnCampaignId))
      .innerJoin(loyaltyWallets, eq(loyaltyWallets.id, loyaltyScoreCampaigns.walletId))
      .where(eq(pos.id, posId));

    return { campaign, orderId: await pushedOrderId(tx, posId, orderClientId) };
  });

/**
 * What the till's sale earns its buyer under the POS's earning campaign, by the very evaluation
 * earning runs once the sale is pushed paid; none when the POS earns nothing. A campaign that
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
    // A sale not pushed yet has no entries: an id none of them names stands in for it.
    target: { targetType: 'pos_order', targetId: orderId ?? randomUUID() },
  };

  const base = { campaignTitle: campaign.title, walletName: campaign.walletName };

  try {
    const prepared = await prepareEarn(ref.orgId, request);
    const preview = await withOrg(ref.orgId, (tx) => previewEarn(tx, request, prepared));

    return { earn: { ...base, ...preview, error: null } };
  } catch (error) {
    if (!(error instanceof ORPCError) || error.status >= 500) throw error;

    return { earn: { ...base, points: null, skips: [], error: error.message } };
  }
};
