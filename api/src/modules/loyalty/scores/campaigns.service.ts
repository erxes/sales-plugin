import { ORPCError } from '@orpc/server';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { pos } from '#/db/schema/pos.ts';
import { loyaltyDealRules, loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import { assertTiersByHand, liveProgram, type Program } from '../programs.ts';
import { rulesWhere } from './rulePlaces.ts';

export const campaignColumns = columnsOf(loyaltyScoreCampaigns);

export const campaignFor = async (tx: Tx, id: string) => {
  const [campaign] = await tx
    .select(campaignColumns)
    .from(loyaltyScoreCampaigns)
    .where(eq(loyaltyScoreCampaigns.id, id));

  if (!campaign) throw notFound('score campaign');

  return campaign;
};

export type Campaign = Awaited<ReturnType<typeof campaignFor>>;

/** Where campaigns earn: per campaign, its deal rules and the POS that name it. */
export const earningPlaces = async (tx: Tx, ids: string[]) => {
  const [rules, tills] = ids.length
    ? await Promise.all([
        rulesWhere(tx, inArray(loyaltyDealRules.campaignId, ids)),
        tx
          .select({ campaignId: pos.earnCampaignId, name: pos.name })
          .from(pos)
          .where(inArray(pos.earnCampaignId, ids))
          .orderBy(asc(pos.name)),
      ])
    : [[], []];

  return (id: string) => ({
    dealRules: rules.filter((rule) => rule.campaignId === id),
    posNames: tills.filter((till) => till.campaignId === id).map((till) => till.name),
  });
};

/**
 * A campaign as members see it: where it earns, and its programme's name as core lists it for
 * sales; null while core no longer does (gone, or not shared with sales).
 */
export const withProgram =
  (programs: Program[]) =>
  <T extends { programId: string }>(campaign: T) => ({
    ...campaign,
    programName: programs.find((program) => program.id === campaign.programId)?.name ?? null,
  });

/** The campaign as members see it, with where it earns and its programme. */
export const campaignOut = async (tx: Tx, id: string, programs: Program[]) => {
  const campaign = await campaignFor(tx, id);
  const places = await earningPlaces(tx, [id]);

  return withProgram(programs)({ ...campaign, ...places(id) });
};

/** The campaign a purchase earns under: only an active one earns; another says so by name. */
export const activeCampaign = async (tx: Tx, id: string) => {
  const campaign = await campaignFor(tx, id);

  if (campaign.status !== 'active') {
    throw new ORPCError('BAD_REQUEST', {
      message: `Score campaign "${campaign.title}" is ${campaign.status}, not active; activate it to give points`,
    });
  }

  return campaign;
};

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/**
 * Tier bands name tiers of a live programme core lists for sales, at least one. A programme whose
 * tiers follow points earned takes none: core sets them by its thresholds.
 */
export const assertTierBands = (
  programs: Program[],
  programId: string,
  bands: { tier: string }[],
) => {
  const program = liveProgram(programs, programId);

  assertTiersByHand(program);

  if (!bands.length) throw refuse('Give the tier rule at least one band');

  const unknown = bands.find((band) => !program.tiers.some((tier) => tier.key === band.tier));

  if (unknown) throw refuse(`"${unknown.tier}" is not a tier of ${program.name}`);
};

/** Score campaigns a setting names (payment types, a POS) are this organisation's. */
export const assertCampaigns = async (tx: Tx, ids: (string | null | undefined)[]) => {
  const wanted = [...new Set(ids.filter((id) => typeof id === 'string'))];

  if (!wanted.length) return;

  const known = await tx
    .select({ id: loyaltyScoreCampaigns.id })
    .from(loyaltyScoreCampaigns)
    .where(inArray(loyaltyScoreCampaigns.id, wanted));

  if (known.length < wanted.length) throw notFound('score campaign');
};
