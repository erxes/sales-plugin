import { eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { audit } from '#/db/core-functions.ts';
import { voucherCampaigns, vouchers } from '#/db/schema/vouchers.ts';
import { writes } from '#/orpc.ts';
import { found, Id } from '#/modules/shared.ts';
import { viaMember } from '../events.ts';
import { applyScoreChange } from '../ledger.ts';
import { Owner } from '../schemas.ts';
import { issueVouchers, refuse } from './lifecycle.ts';

/**
 * Sells the owner one voucher of the campaign for its `buyScore` points of its wallet: the points
 * leave and the voucher is given together, or neither happens. The campaign's owner limit holds.
 */
export const buy = writes(permission('voucher.issue'))
  .route({ summary: "Sell an owner one voucher for the campaign's price in wallet points" })
  .input(Owner.extend({ campaignId: Id }))
  .output(z.object({ voucherId: z.string(), entryId: z.string() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const campaign = found('voucher campaign')(
      await tx.select().from(voucherCampaigns).where(eq(voucherCampaigns.id, input.campaignId)),
    );

    if (!campaign.buyScore || !campaign.buyWalletId) {
      throw refuse(`${campaign.title} doesn't sell vouchers for points`);
    }

    const owner = { ownerType: input.ownerType, ownerId: input.ownerId };

    const {
      issued: [voucher],
      refused: [limited],
    } = await issueVouchers(tx, member.orgId, campaign, [owner], {
      by: member.userId,
      source: 'purchase',
    });

    if (!voucher) throw refuse(limited?.reason ?? 'No voucher was given');

    const { entry } = await applyScoreChange(tx, member.orgId, {
      walletId: campaign.buyWalletId,
      owner,
      action: 'subtract',
      points: -campaign.buyScore,
      via: viaMember(member),
      targetType: 'voucher',
      targetId: voucher.id,
      description: `Bought voucher ${campaign.title}`,
    });

    // The ledger entry it came from.
    await tx.update(vouchers).set({ sourceId: entry.id }).where(eq(vouchers.id, voucher.id));

    await audit(tx, member.userId, {
      action: 'voucher.bought',
      targetType: 'voucher',
      targetId: voucher.id,
      label: campaign.title,
      changes: { ...owner, campaignId: campaign.id, points: campaign.buyScore },
    });

    return { voucherId: voucher.id, entryId: entry.id };
  });
