import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, gte, isNull, ne, or } from 'drizzle-orm';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { loyaltyWallets } from '#/db/schema/loyalty.ts';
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

/** Active wallets, or a wallet's (`parent`) tiers lowest first; with no `parent` every tier. */
const walletRecords = async (tx: Tx, type: LoyaltyRecordType, parent: string) => {
  const wallets = await tx
    .select({ id: loyaltyWallets.id, name: loyaltyWallets.name, tiers: loyaltyWallets.tiers })
    .from(loyaltyWallets)
    .where(
      parent && type === LOYALTY_RECORD_TYPES.tier
        ? eq(loyaltyWallets.id, parent)
        : isNull(loyaltyWallets.archivedAt),
    )
    .orderBy(asc(loyaltyWallets.createdAt));

  if (type === LOYALTY_RECORD_TYPES.wallet) {
    return wallets.map((wallet) => ({ value: wallet.id, label: wallet.name }));
  }

  return wallets.flatMap((wallet) =>
    wallet.tiers
      .filter((tier) => !tier.deprecated)
      .map((tier) => ({
        value: tier.key,
        label: parent ? tier.name : `${wallet.name} · ${tier.name}`,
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
 * The choices of the loyalty actions' inputs: wallets and their tiers ("Wallet · Tier" with no
 * `parent`, for conditions), score campaigns and their earning rows, and voucher campaigns.
 */
export const loyaltyRecords = (member: PluginMember, type: LoyaltyRecordType, parent: string) => {
  if (type === LOYALTY_RECORD_TYPES.voucherCampaign) {
    return member.can(permission('voucher.view')) || member.can(permission('voucher.manage'))
      ? runInOrg(member.orgId, voucherCampaignRecords)
      : Promise.resolve([]);
  }

  return member.can(permission('loyalty.view')) ||
    member.can(permission('loyalty_wallet.manage')) ||
    member.can(permission('loyalty_campaign.manage'))
    ? runInOrg(member.orgId, (tx) =>
        type === LOYALTY_RECORD_TYPES.campaign || type === LOYALTY_RECORD_TYPES.earnRow
          ? campaignRecords(tx, type, parent)
          : walletRecords(tx, type, parent),
      )
    : Promise.resolve([]);
};
