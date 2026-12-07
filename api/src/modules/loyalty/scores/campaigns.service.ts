import { ORPCError } from '@orpc/server';
import { asc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { pos } from '#/db/schema/pos.ts';
import { loyaltyDealRules, loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import { assertTiersByHand, liveTiers, liveWallet, type Wallet } from '../wallets.ts';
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
 * A campaign as members see it: where it earns, and its wallet's name and owner type as core
 * lists it for sales; both null while core no longer does (gone, or not shared with sales).
 */
export const withWallet =
  (wallets: Wallet[]) =>
  <T extends { walletId: string }>(campaign: T) => {
    const wallet = wallets.find((candidate) => candidate.id === campaign.walletId);

    return {
      ...campaign,
      walletName: wallet?.name ?? null,
      ownerType: wallet?.ownerType ?? null,
    };
  };

/** The campaign as members see it, with where it earns and its wallet. */
export const campaignOut = async (tx: Tx, id: string, wallets: Wallet[]) => {
  const campaign = await campaignFor(tx, id);
  const places = await earningPlaces(tx, [id]);

  return withWallet(wallets)({ ...campaign, ...places(id) });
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
 * Tier bands name live tiers of a wallet core lists for sales, at least one. A wallet whose
 * tiers follow a measure in core takes none: a deal or an order setting its tier would undo it.
 */
export const assertTierBands = (wallets: Wallet[], walletId: string, bands: { tier: string }[]) => {
  const wallet = liveWallet(wallets, walletId);

  assertTiersByHand(wallet);

  if (!bands.length) throw refuse('Give the tier rule at least one band');

  const tiers = liveTiers(wallet);
  const unknown = bands.find((band) => !tiers.some((tier) => tier.key === band.tier));

  if (unknown) throw refuse(`"${unknown.tier}" is not a tier of ${wallet.name}`);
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
