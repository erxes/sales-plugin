import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { loyaltySettlements } from '#/db/schema/loyalty.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import { readsCore } from '#/orpc.ts';
import { Id } from '#/modules/shared.ts';
import { salesWallets, tierName, type Wallet } from '../wallets.ts';
import { tierForPurchase } from './bands.ts';
import { type EarnRequest, prepareEarn, previewEarn } from './earn.ts';
import { dealForPoints, dealOwners, dealPurchase, madeByOrder, ownerIn } from './purchases.ts';
import { type DealRule, dealRules, pointsAt, type StagePlace, tierAt } from './rules.service.ts';
import { Skip } from './schemas.ts';
import { settlementsOf } from './settlements.ts';

// A deal as loyalty sees it, for its record: what it stands at in core (earned per campaign,
// paid per wallet, and what core refused), what it earns at its pipeline's earning stages worked
// out as earning would, and the tiers it sets. The points' history is core's, on the customer.

/** One key the deal stands at in core, with its wallet's and campaign's names. */
const Standing = createSelectSchema(loyaltySettlements)
  .pick({
    walletId: true,
    ownerType: true,
    ownerId: true,
    direction: true,
    points: true,
    amount: true,
    wantedAmount: true,
    error: true,
    updatedAt: true,
  })
  .extend({
    /** Null while core no longer lists the wallet for sales. */
    walletName: z.string().nullable(),
    campaignId: z.string().nullable(),
    campaignTitle: z.string().nullable(),
  });

/** What the deal earns under a campaign at the stages that earn it, as things stand now. */
const PointsAhead = z.object({
  campaignId: z.string(),
  campaignTitle: z.string(),
  walletId: z.string(),
  walletName: z.string().nullable(),
  stageIds: z.array(z.string()),
  /** Null without a customer, or when the campaign can't earn for them (`error` says why). */
  points: z.number().nullable(),
  skips: z.array(Skip),
  error: z.string().nullable(),
});

/** The tier the deal's amount sets at the stages a tier rule reaches; null: no band holds it. */
const TierAhead = z.object({
  walletId: z.string(),
  walletName: z.string(),
  stageIds: z.array(z.string()),
  tier: z.string().nullable(),
  tierName: z.string().nullable(),
  onlyUpgrade: z.boolean(),
});

const DealLoyalty = z.object({
  /** The customer who earns and pays with points; none yet: nothing is earned. */
  customerId: z.string().nullable(),
  standing: z.array(Standing),
  earns: z.array(PointsAhead),
  /** Entering one gives back everything the deal earned and was paid with. */
  refundStageIds: z.array(z.string()),
  tiers: z.array(TierAhead),
});

/** The pipeline's live stages, as rules read where a deal stands. */
const placesOf = async (tx: Tx, pipeline: { id: string; boardId: string }) => {
  const rows = await tx
    .select({ stageId: stages.id, probability: stages.probability })
    .from(stages)
    .where(and(eq(stages.pipelineId, pipeline.id), isNull(stages.archivedAt)))
    .orderBy(asc(stages.order));

  return rows.map((row): StagePlace => ({
    ...row,
    pipelineId: pipeline.id,
    boardId: pipeline.boardId,
  }));
};

/** Per campaign, the stages that earn it; per tier rule, the stages it sets the tier at. */
const stagesOf = (rules: DealRule[], places: StagePlace[]) => {
  const byCampaign = new Map<string, string[]>();
  const byRule = new Map<string, { rule: DealRule; stageIds: string[] }>();
  const refundStageIds: string[] = [];

  for (const place of places) {
    const at = pointsAt(rules, place);
    const tierRule = tierAt(rules, place);

    for (const campaignId of at.earns) {
      byCampaign.set(campaignId, [...(byCampaign.get(campaignId) ?? []), place.stageId]);
    }

    if (at.refunds) refundStageIds.push(place.stageId);

    if (tierRule) {
      const stageIds = [...(byRule.get(tierRule.id)?.stageIds ?? []), place.stageId];

      byRule.set(tierRule.id, { rule: tierRule, stageIds });
    }
  }

  return { byCampaign, tierRules: [...byRule.values()], refundStageIds };
};

/** Everything but the points ahead, which ask core: read in one transaction. */
const readDeal = async (tx: Tx, member: PluginMember, dealId: string) => {
  const { pipeline } = await dealFor(tx, member, dealId);
  const deal = await dealForPoints(tx, dealId);
  const places = await placesOf(tx, pipeline);
  // A deal a POS order made earns nothing: the order earned for the purchase.
  const rules = (await madeByOrder(tx, dealId)) ? [] : await dealRules(tx);
  const { byCampaign, tierRules, refundStageIds } = stagesOf(rules, places);
  const standing = await settlementsOf(tx, { targetType: 'deal', targetId: dealId });

  const ids = [...new Set([...byCampaign.keys(), ...standing.map((row) => row.ruleRef)])].filter(
    Boolean,
  );

  const campaigns = ids.length
    ? await tx
        .select({
          id: loyaltyScoreCampaigns.id,
          title: loyaltyScoreCampaigns.title,
          walletId: loyaltyScoreCampaigns.walletId,
          order: loyaltyScoreCampaigns.order,
        })
        .from(loyaltyScoreCampaigns)
        .where(inArray(loyaltyScoreCampaigns.id, ids))
        .orderBy(asc(loyaltyScoreCampaigns.order))
    : [];

  return {
    deal,
    purchase: await dealPurchase(tx, deal),
    campaigns,
    byCampaign,
    tierRules,
    refundStageIds,
    standing,
  };
};

type Read = Awaited<ReturnType<typeof readDeal>>;

/** The tiers the deal's amount sets where tier rules reach its pipeline. */
const tiersAhead = (read: Read, wallets: Wallet[]) =>
  read.tierRules.flatMap(({ rule, stageIds }) => {
    const wallet = wallets.find((candidate) => candidate.id === rule.walletId);

    if (!wallet) return [];

    const outcome = tierForPurchase(wallet.tiers, { bands: rule.bands }, read.deal.totalAmount);
    const tier = 'tier' in outcome ? outcome.tier : null;

    return [
      {
        walletId: wallet.id,
        walletName: wallet.name,
        stageIds,
        tier,
        tierName: tierName(wallet, tier),
        onlyUpgrade: rule.onlyUpgrade,
      },
    ];
  });

/**
 * What the deal earns under each campaign its stages earn, by the very evaluation a restate
 * runs; a campaign that can't earn for the deal's owner says why instead of failing the rest.
 */
const pointsAhead = (orgId: string, read: Read, wallets: Wallet[]) => {
  const owners = dealOwners(read.deal);
  const walletOf = (walletId: string) => wallets.find((wallet) => wallet.id === walletId);

  const earning = read.campaigns.flatMap(({ id, title, walletId }) => {
    const stageIds = read.byCampaign.get(id);

    return stageIds ? [{ campaignId: id, campaignTitle: title, walletId, stageIds }] : [];
  });

  return Promise.all(
    earning.map(async (campaign) => {
      const wallet = walletOf(campaign.walletId);
      const base = { ...campaign, walletName: wallet?.name ?? null };
      // The customer earns in a customer wallet, the company in a company one; a wallet core no
      // longer lists fails in `prepareEarn`, which says why.
      const owner = wallet ? ownerIn(owners, wallet) : (owners[0] ?? null);

      if (!owner) return { ...base, points: null, skips: [], error: null };

      // What the key first earned with, as a restate reads it.
      const kept = read.standing.find(
        (row) =>
          row.direction === 'earn' &&
          row.ruleRef === campaign.campaignId &&
          row.ownerType === owner.ownerType &&
          row.ownerId === owner.ownerId,
      );

      const request: EarnRequest = {
        campaignId: campaign.campaignId,
        owner,
        purchase: read.purchase,
        target: { targetType: 'deal', targetId: read.deal.id },
        basis: kept?.earnBasis ?? null,
      };

      try {
        const prepared = await prepareEarn(orgId, request, wallets);
        const { points, skips } = await previewEarn(orgId, request, prepared);

        return { ...base, points, skips, error: null };
      } catch (error) {
        if (!(error instanceof ORPCError) || error.status >= 500) throw error;

        return { ...base, points: null, skips: [], error: error.message };
      }
    }),
  );
};

/** The deal's loyalty: what it stands at in core, and what its stages would earn, give back or set. */
const ofDeal = readsCore(permission('loyalty.view'), permission('deal.manage'))
  .route({
    summary:
      "Get a deal's loyalty: points it stands at in core, and what its stages earn or refund",
  })
  .input(z.object({ dealId: Id }))
  .output(DealLoyalty)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const read = await inOrg((tx) => readDeal(tx, member, input.dealId));
    const wallets = await salesWallets(member.orgId);
    const titleOf = (id: string) => read.campaigns.find((campaign) => campaign.id === id)?.title;

    return {
      customerId: read.deal.customerId,
      standing: read.standing.map(({ ruleRef, ...row }) => ({
        ...row,
        walletName: wallets.find((wallet) => wallet.id === row.walletId)?.name ?? null,
        campaignId: ruleRef || null,
        campaignTitle: ruleRef ? (titleOf(ruleRef) ?? null) : null,
      })),
      earns: await pointsAhead(member.orgId, read, wallets),
      refundStageIds: read.refundStageIds,
      tiers: tiersAhead(read, wallets),
    };
  });

export const dealLoyaltyProcedures = { ofDeal };
