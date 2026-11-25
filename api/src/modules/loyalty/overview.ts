import { asc, count, eq, isNull, sql, sum } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { couponCampaigns } from '#/db/schema/coupons.ts';
import {
  loyaltyBalances,
  loyaltyWallets,
  OWNER_TYPES,
  TIER_MEASURES,
} from '#/db/schema/loyalty.ts';
import { pipelines } from '#/db/schema/pipelines.ts';
import { pos } from '#/db/schema/pos.ts';
import { loyaltyDealRules, loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { voucherCampaigns } from '#/db/schema/vouchers.ts';
import { reads } from '#/orpc.ts';

// Each live wallet's program at a glance: who holds its points, which campaigns earn into it
// and whether they earn anywhere, what takes it as a payment, and what sets its tiers. Below
// them, how many coupon and voucher campaigns run. One query at a time: the request's
// transaction holds one connection.

const WalletOverview = z.object({
  id: z.string(),
  name: z.string(),
  ownerType: z.enum(OWNER_TYPES),
  tierCount: z.number(),
  /** Tiers follow purchases over time by it; none: deals and POS set them, if anything does. */
  tierMeasure: z.enum(TIER_MEASURES).nullable(),
  members: z.number(),
  /** Spendable points its members hold. */
  held: z.number(),
  /** Active score campaigns; `earnsNowhere`: no deal rule or POS earns it yet. */
  campaigns: z.array(z.object({ id: z.string(), title: z.string(), earnsNowhere: z.boolean() })),
  /** Pipelines and POS that take it as a payment. */
  payments: z.array(z.string()),
  /** Deal rules that set its tier, and the POS that do. */
  tierRules: z.number(),
  tierPos: z.array(z.string()),
});

const namesOf = (rows: { walletId: string | null; name: string }[], walletId: string) =>
  rows.filter((row) => row.walletId === walletId).map((row) => row.name);

/** The wallet each of a column's payment types names, one row per type. */
const walletOf = (types: typeof pipelines.paymentTypes | typeof pos.paymentTypes) =>
  sql<string | null>`jsonb_array_elements(${types}) ->> 'walletId'`;

/** Pipelines and POS whose payment types name a wallet. */
const paymentNames = async (tx: Tx) => [
  ...(await tx
    .selectDistinct({ walletId: walletOf(pipelines.paymentTypes), name: pipelines.name })
    .from(pipelines)),
  ...(await tx.selectDistinct({ walletId: walletOf(pos.paymentTypes), name: pos.name }).from(pos)),
];

/** Per wallet: its members and the points they hold. */
const holdings = (tx: Tx) =>
  tx
    .select({
      walletId: loyaltyBalances.walletId,
      members: count(),
      held: sql<number>`coalesce(${sum(loyaltyBalances.balance)}, 0)::float8`,
    })
    .from(loyaltyBalances)
    .groupBy(loyaltyBalances.walletId);

/** Active score campaigns, and whether a deal rule or a POS earns each. */
const activeCampaigns = async (tx: Tx) => {
  const campaigns = await tx
    .select({
      id: loyaltyScoreCampaigns.id,
      title: loyaltyScoreCampaigns.title,
      walletId: loyaltyScoreCampaigns.walletId,
    })
    .from(loyaltyScoreCampaigns)
    .where(eq(loyaltyScoreCampaigns.status, 'active'))
    .orderBy(asc(loyaltyScoreCampaigns.order), asc(loyaltyScoreCampaigns.title));

  const rules = await tx.selectDistinct({ id: loyaltyDealRules.campaignId }).from(loyaltyDealRules);
  const tills = await tx.selectDistinct({ id: pos.earnCampaignId }).from(pos);

  const earning = new Set([...rules, ...tills].map((row) => row.id));

  return campaigns.map((campaign) => ({ ...campaign, earnsNowhere: !earning.has(campaign.id) }));
};

const tierSetters = async (tx: Tx) => ({
  rules: await tx
    .select({ walletId: loyaltyDealRules.walletId, rules: count() })
    .from(loyaltyDealRules)
    .groupBy(loyaltyDealRules.walletId),
  tills: await tx
    .select({ walletId: sql<string>`${pos.earnTier} ->> 'walletId'`, name: pos.name })
    .from(pos)
    .where(sql`${pos.earnTier} is not null`),
});

/** Every live wallet's program, oldest first, and how many coupon and voucher campaigns run. */
const get = reads(permission('loyalty.view'))
  .route({
    summary: "Get live wallets' members, points, campaigns, and active coupon and voucher counts",
  })
  .output(
    z.object({
      wallets: z.array(WalletOverview),
      activeCouponCampaigns: z.number(),
      activeVoucherCampaigns: z.number(),
    }),
  )
  .handler(async ({ context: { tx } }) => {
    const wallets = await tx
      .select({
        id: loyaltyWallets.id,
        name: loyaltyWallets.name,
        ownerType: loyaltyWallets.ownerType,
        tiers: loyaltyWallets.tiers,
        tierMeasure: loyaltyWallets.tierMeasure,
      })
      .from(loyaltyWallets)
      .where(isNull(loyaltyWallets.archivedAt))
      .orderBy(asc(loyaltyWallets.createdAt));

    const held = await holdings(tx);
    const campaigns = await activeCampaigns(tx);
    const payments = await paymentNames(tx);
    const tiers = await tierSetters(tx);

    const [coupons] = await tx
      .select({ total: count() })
      .from(couponCampaigns)
      .where(eq(couponCampaigns.status, 'active'));

    const [vouchers] = await tx
      .select({ total: count() })
      .from(voucherCampaigns)
      .where(eq(voucherCampaigns.status, 'active'));

    return {
      wallets: wallets.map(({ tiers: walletTiers, ...wallet }) => {
        const holding = held.find((row) => row.walletId === wallet.id);

        return {
          ...wallet,
          tierCount: walletTiers.filter((tier) => !tier.deprecated).length,
          members: holding?.members ?? 0,
          held: holding?.held ?? 0,
          campaigns: campaigns
            .filter((campaign) => campaign.walletId === wallet.id)
            .map(({ walletId: _walletId, ...campaign }) => campaign),
          payments: namesOf(payments, wallet.id),
          tierRules: tiers.rules.find((row) => row.walletId === wallet.id)?.rules ?? 0,
          tierPos: namesOf(tiers.tills, wallet.id),
        };
      }),
      activeCouponCampaigns: coupons?.total ?? 0,
      activeVoucherCampaigns: vouchers?.total ?? 0,
    };
  });

export const loyaltyOverviewProcedures = { get };
