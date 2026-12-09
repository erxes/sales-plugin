import { ORPCError } from '@orpc/server';
import { sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { type couponCampaigns, coupons } from '#/db/schema/coupons.ts';
import type { Owner } from '../schemas.ts';
import { generateCodes } from './codes.ts';

/**
 * Makes `count` new codes of the campaign by its code rule; refuses when none could be made (a
 * static code that exists already). Codes given to an `owner` work only on that owner's sales.
 * `id` names the one code a purchase makes: the points that buy it name it in core first.
 */
export const issueCodes = async (
  tx: Tx,
  orgId: string,
  campaign: Pick<typeof couponCampaigns.$inferSelect, 'id' | 'codeRule'>,
  count: number,
  owner: Owner | null = null,
  id?: string,
) => {
  const rule = campaign.codeRule;

  // One generation at a time, so codes made side by side don't collide.
  await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('sales.coupon_codes', 0))`);

  const taken = new Set(
    rule.staticCode
      ? []
      : (await tx.select({ code: coupons.code }).from(coupons)).map((row) => row.code),
  );

  const codes = generateCodes(rule, count, taken);

  const created = await tx
    .insert(coupons)
    .values(
      codes.map((code) => ({
        ...(id && count === 1 && { id }),
        orgId,
        campaignId: campaign.id,
        code,
        usageLimit: rule.usageLimit,
        redemptionLimitPerUser: rule.redemptionLimitPerUser,
        ownerType: owner?.ownerType ?? null,
        ownerId: owner?.ownerId ?? null,
      })),
    )
    .onConflictDoNothing()
    .returning({ id: coupons.id, code: coupons.code });

  if (!created.length) {
    throw new ORPCError('CONFLICT', { message: `The code ${codes.join(', ')} exists already` });
  }

  return created;
};
