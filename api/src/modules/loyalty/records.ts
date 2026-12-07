import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, gte, isNull, ne, or } from 'drizzle-orm';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { voucherCampaigns } from '#/db/schema/vouchers.ts';
import { LOYALTY_RECORD_TYPES } from '#/loyalty-manifest.ts';
import { runInOrg } from '#/orpc.ts';

type LoyaltyRecordType = (typeof LOYALTY_RECORD_TYPES)[keyof typeof LOYALTY_RECORD_TYPES];

/** Active score campaigns in their order; a campaign's (`parent`) earning rows in theirs. */
const campaignRecords = async (tx: Tx, type: LoyaltyRecordType, parent: string) => {
  const campaigns = await tx
    .select({
      id: loyaltyScoreCampaigns.id,
      title: loyaltyScoreCampaigns.title,
      earnTable: loyaltyScoreCampaigns.earnTable,
    })
    .from(loyaltyScoreCampaigns)
    .where(
      type === LOYALTY_RECORD_TYPES.earnRow && parent
        ? eq(loyaltyScoreCampaigns.id, parent)
        : ne(loyaltyScoreCampaigns.status, 'archived'),
    )
    .orderBy(asc(loyaltyScoreCampaigns.order), asc(loyaltyScoreCampaigns.createdAt));

  if (type === LOYALTY_RECORD_TYPES.campaign) {
    return campaigns.map((campaign) => ({ value: campaign.id, label: campaign.title }));
  }

  return campaigns.flatMap((campaign) =>
    campaign.earnTable.rows.map((row) => ({
      value: row.key,
      label: parent ? row.name : `${campaign.title} · ${row.name}`,
    })),
  );
};

/**
 * Voucher campaigns that give vouchers now or will, by title: active, with neither their end nor
 * their finish date of use passed. One that has not started yet is there, so an automation can
 * be ready for it.
 */
const voucherCampaignRecords = (tx: Tx) => {
  const now = new Date();

  return tx
    .select({ value: voucherCampaigns.id, label: voucherCampaigns.title })
    .from(voucherCampaigns)
    .where(
      and(
        eq(voucherCampaigns.status, 'active'),
        or(isNull(voucherCampaigns.endDate), gte(voucherCampaigns.endDate, now)),
        or(isNull(voucherCampaigns.finishDateOfUse), gte(voucherCampaigns.finishDateOfUse, now)),
      ),
    )
    .orderBy(asc(voucherCampaigns.title), asc(voucherCampaigns.createdAt));
};

/**
 * The choices of the loyalty actions' inputs: score campaigns and their earning rows, and voucher
 * campaigns. Wallets and tiers are core's, which its own actions pick.
 */
export const loyaltyRecords = (member: PluginMember, type: LoyaltyRecordType, parent: string) => {
  if (type === LOYALTY_RECORD_TYPES.voucherCampaign) {
    return member.can(permission('voucher.view')) || member.can(permission('voucher.manage'))
      ? runInOrg(member.orgId, voucherCampaignRecords)
      : Promise.resolve([]);
  }

  return member.can(permission('loyalty.view')) || member.can(permission('loyalty_campaign.manage'))
    ? runInOrg(member.orgId, (tx) => campaignRecords(tx, type, parent))
    : Promise.resolve([]);
};
