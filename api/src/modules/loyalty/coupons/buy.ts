import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { couponCampaigns } from '#/db/schema/coupons.ts';
import { writes } from '#/orpc.ts';
import { found, Id } from '#/modules/shared.ts';
import { viaMember } from '../events.ts';
import { applyScoreChange } from '../ledger.ts';
import { Owner } from '../schemas.ts';
import { issueCodes } from './issue.ts';

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/**
 * Sells the owner one new code for the campaign's `buyScore` points of its wallet: the points
 * leave and the code is made together, or neither happens.
 */
export const buy = writes(permission('coupon.manage'))
  .route({ summary: "Sell an owner a new coupon code for the campaign's price in wallet points" })
  .input(Owner.extend({ campaignId: Id }))
  .output(z.object({ couponId: z.string(), code: z.string(), entryId: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const campaign = found('coupon campaign')(
      await tx.select().from(couponCampaigns).where(eq(couponCampaigns.id, input.campaignId)),
    );

    if (campaign.status !== 'active') throw refuse(`${campaign.title} is not active`);

    if (campaign.endDate < new Date()) throw refuse(`${campaign.title} has ended`);

    if (campaign.buyScore === null || !campaign.buyWalletId) {
      throw refuse(`${campaign.title} doesn't sell codes for points`);
    }

    // The buyer owns the code: only their sales use it.
    const [coupon] = await issueCodes(tx, member.orgId, campaign, 1, {
      ownerType: input.ownerType,
      ownerId: input.ownerId,
    });

    if (!coupon) throw new ORPCError('CONFLICT', { message: 'No code was made' });

    const { entry } = await applyScoreChange(tx, member.orgId, {
      walletId: campaign.buyWalletId,
      owner: { ownerType: input.ownerType, ownerId: input.ownerId },
      action: 'subtract',
      points: -campaign.buyScore,
      via: viaMember(member),
      targetType: 'coupon',
      targetId: coupon.id,
      description: `Bought coupon ${coupon.code}`,
    });

    await audit(tx, member.userId, {
      action: 'coupon.bought',
      targetType: 'coupon',
      targetId: coupon.id,
      label: coupon.code,
      changes: { ...input, points: campaign.buyScore },
    });

    return { couponId: coupon.id, code: coupon.code, entryId: entry.id };
  });
