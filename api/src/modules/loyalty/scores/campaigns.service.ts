import { ORPCError } from '@orpc/server';
import { and, asc, eq, inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyBalances, loyaltyWallets } from '#/db/schema/loyalty.ts';
import { pos } from '#/db/schema/pos.ts';
import { loyaltyDealRules, loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import { ownerAccount } from '../accounts.service.ts';
import type { Owner } from '../schemas.ts';
import { activeWallet, walletFor } from '../wallets.service.ts';
import { rulesWhere } from './rulePlaces.ts';

export const campaignColumns = {
  ...columnsOf(loyaltyScoreCampaigns),
  walletName: loyaltyWallets.name,
  ownerType: loyaltyWallets.ownerType,
};

export const campaignFor = async (tx: Tx, id: string) => {
  const [campaign] = await tx
    .select(campaignColumns)
    .from(loyaltyScoreCampaigns)
    .innerJoin(loyaltyWallets, eq(loyaltyWallets.id, loyaltyScoreCampaigns.walletId))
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

/** The campaign as members see it: with where it earns. */
export const campaignOut = async (tx: Tx, id: string) => {
  const campaign = await campaignFor(tx, id);
  const places = await earningPlaces(tx, [id]);

  return { ...campaign, ...places(id) };
};

/**
 * The campaign a purchase earns or spends under, with its wallet: it must be active, and its
 * wallet must hold the owner's kind of balance. A draft or archived one says so by name.
 */
export const activeCampaign = async (tx: Tx, id: string, owner: Owner) => {
  const campaign = await campaignFor(tx, id);

  if (campaign.status !== 'active') {
    throw new ORPCError('BAD_REQUEST', {
      message: `Score campaign "${campaign.title}" is ${campaign.status}, not active; activate it to give or take points`,
    });
  }

  if (campaign.ownerType !== owner.ownerType) {
    throw new ORPCError('BAD_REQUEST', {
      message: `Score campaign "${campaign.title}" is for ${campaign.ownerType} owners, not ${owner.ownerType}`,
    });
  }

  return { campaign, wallet: await walletFor(tx, campaign.walletId) };
};

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/**
 * Tier bands name live tiers of the wallet, at least one. A wallet whose tiers follow purchases
 * over time takes none: a deal or an order setting its tier would undo that.
 */
export const assertTierBands = async (tx: Tx, walletId: string, bands: { tier: string }[]) => {
  const wallet = await activeWallet(tx, walletId);

  if (wallet.tierMeasure) {
    throw refuse(
      `"${wallet.name}" tiers follow purchases over time, so deals and orders can’t set them`,
    );
  }

  if (!bands.length) throw refuse('Give the tier rule at least one band');

  const unknown = bands.find(
    (band) => !wallet.tiers.some((tier) => tier.key === band.tier && !tier.deprecated),
  );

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

/** The owner's account in the wallet: its spendable balance and tier, none before any write. */
export const ownerBalance = async (tx: Tx, owner: Owner, walletId: string) => {
  const account = await ownerAccount(tx, owner);

  if (!account) return { account: undefined, balance: 0, tier: null };

  const [row] = await tx
    .select({ balance: loyaltyBalances.balance, tier: loyaltyBalances.tier })
    .from(loyaltyBalances)
    .where(and(eq(loyaltyBalances.accountId, account.id), eq(loyaltyBalances.walletId, walletId)));

  return { account, balance: row?.balance ?? 0, tier: row?.tier ?? null };
};
