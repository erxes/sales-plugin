import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { couponCampaigns } from '#/db/schema/coupons.ts';
import { callsCore } from '#/orpc.ts';
import { found, Id } from '#/modules/shared.ts';
import { buyWithPoints } from '../buying.ts';
import { PointOwner } from '../schemas.ts';
import { issueCodes } from './issue.ts';

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/**
 * Sells the owner one new code for the campaign's `buyScore` points of its core programme: the
 * points leave first, and come back when the code can't be made.
 */
export const buy = callsCore(permission('coupon.manage'))
  .route({
    summary: "Sell an owner a new coupon code for the campaign's price in core programme points",
  })
  .input(PointOwner.extend({ campaignId: Id }))
  .output(z.object({ couponId: z.string(), code: z.string(), entryId: z.string() }))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const campaign = found('coupon campaign')(
      await withOrg(member.orgId, (tx) =>
        tx.select().from(couponCampaigns).where(eq(couponCampaigns.id, input.campaignId)),
      ),
    );

    if (campaign.status !== 'active') throw refuse(`${campaign.title} is not active`);

    if (campaign.endDate < new Date()) throw refuse(`${campaign.title} has ended`);

    if (campaign.buyScore === null || !campaign.buyProgramId) {
      throw refuse(`${campaign.title} doesn't sell codes for points`);
    }

    const owner = { ownerType: input.ownerType, ownerId: input.ownerId };
    const couponId = randomUUID();

    const bought = {
      ...owner,
      targetType: 'coupon' as const,
      targetId: couponId,
      note: `Bought a code of ${campaign.title}`,
    };

    const purchase = { bought, programId: campaign.buyProgramId, points: campaign.buyScore };

    return buyWithPoints(member.orgId, purchase, (entryId) =>
      inOrg(async (tx) => {
        // The buyer owns the code: only their sales use it.
        const [coupon] = await issueCodes(tx, member.orgId, campaign, 1, owner, couponId);

        if (!coupon) throw new ORPCError('CONFLICT', { message: 'No code was made' });

        await audit(tx, member.userId, {
          action: 'coupon.bought',
          targetType: 'coupon',
          targetId: coupon.id,
          label: coupon.code,
          changes: { ...input, points: campaign.buyScore },
        });

        return { couponId: coupon.id, code: coupon.code, entryId };
      }),
    );
  });
