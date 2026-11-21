import type { PluginMember } from '@erxes/plugin-sdk';
import { asc, eq, isNull, ne } from 'drizzle-orm';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { loyaltyWallets } from '#/db/schema/loyalty.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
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
 * The choices of the loyalty actions' inputs: wallets and their tiers ("Wallet · Tier" with no
 * `parent`, for conditions), score campaigns and their earning rows.
 */
export const loyaltyRecords = (member: PluginMember, type: LoyaltyRecordType, parent: string) =>
  member.can(permission('loyalty.view')) ||
  member.can(permission('loyalty_wallet.manage')) ||
  member.can(permission('loyalty_campaign.manage'))
    ? runInOrg(member.orgId, (tx) =>
        type === LOYALTY_RECORD_TYPES.campaign || type === LOYALTY_RECORD_TYPES.earnRow
          ? campaignRecords(tx, type, parent)
          : walletRecords(tx, type, parent),
      )
    : Promise.resolve([]);
