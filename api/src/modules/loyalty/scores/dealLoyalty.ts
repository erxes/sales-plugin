import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { loyaltySalePoints } from '#/db/schema/loyalty.ts';
import { stages } from '#/db/schema/pipelines.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import { readsCore } from '#/orpc.ts';
import { Id } from '#/modules/shared.ts';
import { PointOwner } from '../schemas.ts';
import { salesPrograms, tierName, type Program } from '../programs.ts';
import { tierForPurchase } from './bands.ts';
import { type EarnRequest, prepareEarn, previewEarn } from './earn.ts';
import {
  dealForPoints,
  dealOwner,
  dealPointContacts,
  dealPurchase,
  madeByOrder,
} from './purchases.ts';
import { type DealRule, dealRules, pointsAt, type StagePlace, tierAt } from './rules.service.ts';
import { Skip } from './schemas.ts';
import { rowsOf } from './standing.ts';

// A deal as loyalty sees it, for its record: what it stands at in core (earned per campaign,
// paid per programme), what it earns at its pipeline's earning stages worked out as earning
// would, and the tiers it sets. The points' history is core's, on the customer or company.

/** What the deal stands at in core for a campaign or programme, with their names. */
const Standing = createSelectSchema(loyaltySalePoints, {
  kind: z.enum(['earn', 'spend']),
})
  .pick({
    programId: true,
    ownerType: true,
    ownerId: true,
    kind: true,
    points: true,
    amount: true,
    updatedAt: true,
  })
  .extend({
    /** Null while core no longer lists the programme for sales. */
    programName: z.string().nullable(),
    campaignId: z.string().nullable(),
    campaignTitle: z.string().nullable(),
  });

/** What the deal earns under a campaign at the stages that earn it, as things stand now. */
const PointsAhead = z.object({
  campaignId: z.string(),
  campaignTitle: z.string(),
  programId: z.string(),
  programName: z.string().nullable(),
  stageIds: z.array(z.string()),
  /** Null without an owner, or when the campaign can't earn for them (`error` says why). */
  points: z.number().nullable(),
  skips: z.array(Skip),
  error: z.string().nullable(),
});

/** The tier the deal's amount sets at the stages a tier rule reaches; null: no band holds it. */
const TierAhead = z.object({
  programId: z.string(),
  programName: z.string(),
  stageIds: z.array(z.string()),
  tier: z.string().nullable(),
  tierName: z.string().nullable(),
  onlyUpgrade: z.boolean(),
});

const DealLoyalty = z.object({
  /** Who earns and pays with points: its customer, else its company; none yet: nothing is earned. */
  owner: PointOwner.nullable(),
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

  const standing = (await rowsOf(tx, { targetType: 'deal', targetId: dealId })).flatMap((row) =>
    row.kind === 'tier' ? [] : [{ ...row, kind: row.kind }],
  );

  const ids = [
    ...new Set([
      ...byCampaign.keys(),
      ...standing.flatMap((row) => (row.kind === 'earn' ? [row.ref] : [])),
    ]),
  ];

  const campaigns = ids.length
    ? await tx
        .select({
          id: loyaltyScoreCampaigns.id,
          title: loyaltyScoreCampaigns.title,
          programId: loyaltyScoreCampaigns.programId,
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

/** The deal's points owner, as a restate reads it: core says whether a contact it lost was deleted. */
const withOwner = async (orgId: string, read: Awaited<ReturnType<typeof readDeal>>) => ({
  ...read,
  owner: dealOwner(await dealPointContacts(orgId, read.deal, read.standing)),
});

type Read = Awaited<ReturnType<typeof withOwner>>;

/** The tiers the deal's amount sets where tier rules reach its pipeline. */
const tiersAhead = (read: Read, programs: Program[]) =>
  read.tierRules.flatMap(({ rule, stageIds }) => {
    const program = programs.find((candidate) => candidate.id === rule.programId);

    if (!program) return [];

    const outcome = tierForPurchase(program.tiers, { bands: rule.bands }, read.deal.totalAmount);
    const tier = 'tier' in outcome ? outcome.tier : null;

    return [
      {
        programId: program.id,
        programName: program.name,
        stageIds,
        tier,
        tierName: tierName(program, tier),
        onlyUpgrade: rule.onlyUpgrade,
      },
    ];
  });

/**
 * What the deal earns under each campaign its stages earn, by the very evaluation a restate
 * runs; a campaign that can't earn for the deal's owner says why instead of failing the rest.
 */
const pointsAhead = (orgId: string, read: Read, programs: Program[]) => {
  const owner = read.owner;

  const earning = read.campaigns.flatMap(({ id, title, programId }) => {
    const stageIds = read.byCampaign.get(id);

    return stageIds ? [{ campaignId: id, campaignTitle: title, programId, stageIds }] : [];
  });

  return Promise.all(
    earning.map(async (campaign) => {
      const program = programs.find((candidate) => candidate.id === campaign.programId);
      const base = { ...campaign, programName: program?.name ?? null };

      if (!owner) return { ...base, points: null, skips: [], error: null };

      // What the deal first earned with under the campaign, as a restate reads it.
      const kept = read.standing.find(
        (row) =>
          row.kind === 'earn' &&
          row.ref === campaign.campaignId &&
          row.ownerType === owner.ownerType &&
          row.ownerId === owner.ownerId,
      );

      const request: EarnRequest = {
        campaignId: campaign.campaignId,
        owner,
        purchase: read.purchase,
        target: { targetType: 'deal', targetId: read.deal.id },
        basis: kept?.basis ?? null,
      };

      try {
        const prepared = await prepareEarn(orgId, request, programs);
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
    const read = await withOwner(
      member.orgId,
      await inOrg((tx) => readDeal(tx, member, input.dealId)),
    );

    const programs = await salesPrograms(member.orgId);
    const titleOf = (id: string) => read.campaigns.find((campaign) => campaign.id === id)?.title;

    return {
      owner: read.owner,
      standing: read.standing.map(({ ref, ...row }) => ({
        ...row,
        programName: programs.find((program) => program.id === row.programId)?.name ?? null,
        campaignId: row.kind === 'earn' ? ref : null,
        campaignTitle: row.kind === 'earn' ? (titleOf(ref) ?? null) : null,
      })),
      earns: await pointsAhead(member.orgId, read, programs),
      refundStageIds: read.refundStageIds,
      tiers: tiersAhead(read, programs),
    };
  });

export const dealLoyaltyProcedures = { ofDeal };
