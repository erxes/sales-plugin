import { tiersByThreshold } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, eq, gte, isNull, ne, or } from 'drizzle-orm';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { voucherCampaigns } from '#/db/schema/vouchers.ts';
import { LOYALTY_RECORD_TYPES } from '#/loyalty-manifest.ts';
import { runInOrg } from '#/orpc.ts';
import { salesPrograms } from './programs.ts';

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
 * Core's live programmes for sales whose tiers sales sets (no thresholds), or a programme's
 * (`parent`) tiers lowest first; with no `parent` every tier.
 */
const programRecords = async (orgId: string, type: LoyaltyRecordType, parent: string) => {
  const programs = (await salesPrograms(orgId)).filter(
    (program) =>
      (parent && type === LOYALTY_RECORD_TYPES.tier ? program.id === parent : !program.archived) &&
      !tiersByThreshold(program.tiers),
  );

  if (type === LOYALTY_RECORD_TYPES.program) {
    return programs.map((program) => ({ value: program.id, label: program.name }));
  }

  return programs.flatMap((program) =>
    program.tiers.map((tier) => ({
      value: tier.key,
      label: parent ? tier.name : `${program.name} · ${tier.name}`,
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
 * The choices of the loyalty actions' inputs: core's programmes and their tiers ("Programme ·
 * Tier" with no `parent`), score campaigns and their earning rows, and voucher campaigns.
 */
export const loyaltyRecords = (member: PluginMember, type: LoyaltyRecordType, parent: string) => {
  if (type === LOYALTY_RECORD_TYPES.voucherCampaign) {
    return member.can(permission('voucher.view')) || member.can(permission('voucher.manage'))
      ? runInOrg(member.orgId, voucherCampaignRecords)
      : Promise.resolve([]);
  }

  if (
    !member.can(permission('loyalty.view')) &&
    !member.can(permission('loyalty_campaign.manage'))
  ) {
    return Promise.resolve([]);
  }

  return type === LOYALTY_RECORD_TYPES.campaign || type === LOYALTY_RECORD_TYPES.earnRow
    ? runInOrg(member.orgId, (tx) => campaignRecords(tx, type, parent))
    : programRecords(member.orgId, type, parent);
};
