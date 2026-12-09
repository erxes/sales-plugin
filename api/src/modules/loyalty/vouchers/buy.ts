import { randomUUID } from 'node:crypto';
import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { voucherCampaigns } from '#/db/schema/vouchers.ts';
import { callsCore } from '#/orpc.ts';
import { found, Id } from '#/modules/shared.ts';
import { buyWithPoints } from '../buying.ts';
import { PointOwner } from '../schemas.ts';
import { issueVouchers, refuse } from './lifecycle.ts';

/**
 * Sells the owner one voucher of the campaign for its `buyScore` points of its core programme: the
 * points leave first, and come back when the voucher can't be given (the campaign's owner limit,
 * a campaign that stopped).
 */
export const buy = callsCore(permission('voucher.issue'))
  .route({ summary: "Sell an owner one voucher for the campaign's price in core programme points" })
  .input(PointOwner.extend({ campaignId: Id }))
  .output(z.object({ voucherId: z.string(), entryId: z.string() }))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const campaign = found('voucher campaign')(
      await withOrg(member.orgId, (tx) =>
        tx.select().from(voucherCampaigns).where(eq(voucherCampaigns.id, input.campaignId)),
      ),
    );

    if (!campaign.buyScore || !campaign.buyProgramId) {
      throw refuse(`${campaign.title} doesn't sell vouchers for points`);
    }

    const owner = { ownerType: input.ownerType, ownerId: input.ownerId };
    const voucherId = randomUUID();

    const bought = {
      ...owner,
      targetType: 'voucher' as const,
      targetId: voucherId,
      note: `Bought voucher ${campaign.title}`,
    };

    const purchase = { bought, programId: campaign.buyProgramId, points: campaign.buyScore };

    return buyWithPoints(member.orgId, purchase, (entryId) =>
      inOrg(async (tx) => {
        const {
          issued: [voucher],
          refused: [limited],
        } = await issueVouchers(tx, member.orgId, campaign, [owner], {
          by: member,
          source: 'purchase',
          sourceId: entryId,
          id: voucherId,
        });

        if (!voucher) throw refuse(limited?.reason ?? 'No voucher was given');

        await audit(tx, member.userId, {
          action: 'voucher.bought',
          targetType: 'voucher',
          targetId: voucher.id,
          label: campaign.title,
          changes: { ...owner, campaignId: campaign.id, points: campaign.buyScore },
        });

        return { voucherId: voucher.id, entryId };
      }),
    );
  });
