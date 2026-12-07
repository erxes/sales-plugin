import { ORPCError } from '@orpc/server';
import { inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { logger } from '#/logger.ts';
import { mapInSequence } from '#/modules/shared.ts';
import type { Owner } from '../schemas.ts';
import { keepRuleTier, lastRuleTier, setOwnerTier } from '../tiers.ts';
import { pointsFor, salesWallets, type Wallet } from '../wallets.ts';
import { tierForPurchase } from './bands.ts';
import { activeCampaign } from './campaigns.service.ts';
import { type EarnRequest, evaluateEarn, prepareCampaignEarn } from './earn.ts';
import { type Plan, planOf, spendsOf } from './plan.ts';
import { ownerIn } from './purchases.ts';
import {
  dropLeases,
  keyOf,
  LEASE_MS,
  noteRefusal,
  type Settlement,
  type SettleKey,
  settleKey,
  settlementsOf,
  type Target,
  underRecordLock,
  type Wanted,
} from './settlements.ts';

// Restating a record: core is made to match what the record stands for now (`plan.ts`). Each
// key core's settle knows (wallet, owner, direction, campaign) is set to what the record wants;
// keys the record no longer has go to zero. Payments come first (`rank`).

export interface RestateOptions {
  /** Also the payments a save leased: that save failed, or never finished. */
  force?: boolean;
  /** Payments only: what a save put in core before it failed goes back. */
  spendsOnly?: boolean;
}

interface Want {
  key: SettleKey;
  wanted: Wanted;
  /** Why core can't be asked: the wallet is gone from what core lists for sales. */
  unpayable?: string;
}

/** What a payment from a wallet core no longer lists for sales keeps on its key. */
export const GONE_WALLET =
  'This loyalty wallet is gone from erxes, or no longer lists Sales: pay another way, or add Sales to it in Settings › Loyalty';

const sameOwner = (row: Pick<Settlement, 'ownerType' | 'ownerId'>, owner: Owner | null) =>
  owner !== null && row.ownerType === owner.ownerType && row.ownerId === owner.ownerId;

const keyOfRow = (row: Settlement): SettleKey => ({
  targetType: row.targetType,
  targetId: row.targetId,
  walletId: row.walletId,
  ownerType: row.ownerType,
  ownerId: row.ownerId,
  direction: row.direction,
  ruleRef: row.ruleRef,
});

/**
 * What the record pays from each wallet, in the wallet's points. A payment whose money stands
 * unchanged keeps the points it cost: a point's value changed since is no reason to charge or
 * refund it. A changed one is priced as the wallet stands now.
 */
const wantedSpends = (target: Target, plan: Plan, wallets: Wallet[], known: Settlement[]): Want[] =>
  spendsOf(plan).flatMap((spend) => {
    const wallet = wallets.find((candidate) => candidate.id === spend.walletId);

    const paidBy = known.find(
      (row) => row.direction === 'spend' && row.walletId === spend.walletId,
    );

    // A wallet core no longer lists keeps the owner that paid from it. A record with no owner of
    // the wallet's type now (core deleted the contact) leaves the payment as it stands.
    const owner = wallet
      ? ownerIn(plan.owners, wallet)
      : paidBy
        ? { ownerType: paidBy.ownerType, ownerId: paidBy.ownerId }
        : (plan.owners[0] ?? null);

    if (!owner) return [];

    const key: SettleKey = {
      ...target,
      walletId: spend.walletId,
      ...owner,
      direction: 'spend',
      ruleRef: '',
    };

    const row = known.find((candidate) => keyOf(keyOfRow(candidate)) === keyOf(key));
    const kept = row && row.amount === spend.amount && row.error === null ? row.points : null;

    const wanted = {
      points: kept ?? (wallet ? pointsFor(spend.amount, wallet) : 0),
      amount: spend.amount,
      totalAmount: plan.totalAmount,
    };

    return [wallet ? { key, wanted } : { key, wanted, unpayable: GONE_WALLET }];
  });

/**
 * What the record earns under each campaign where it stands, on the basis each key first earned
 * with; a campaign that can't, is skipped. Reads on `tx`, which holds the record's lock.
 */
const wantedEarns = async (
  tx: Tx,
  orgId: string,
  target: Target,
  { plan, known, earnWallets }: Standing,
  wallets: Wallet[],
) => {
  if (plan.cleared) return [];

  const earned = await mapInSequence(plan.earns, async (campaignId) => {
    const wallet = wallets.find((candidate) => candidate.id === earnWallets.get(campaignId));
    // A wallet core no longer lists fails in `prepareCampaignEarn`, which says why.
    const owner = wallet ? ownerIn(plan.owners, wallet) : (plan.owners[0] ?? null);

    if (!owner) return [];

    const kept = known.find(
      (row) => row.direction === 'earn' && row.ruleRef === campaignId && sameOwner(row, owner),
    );

    const request: EarnRequest = {
      campaignId,
      owner,
      purchase: plan.purchase,
      target,
      basis: kept?.earnBasis ?? null,
    };

    try {
      const campaign = await activeCampaign(tx, campaignId);
      const prepared = await prepareCampaignEarn(orgId, campaign, request, wallets);
      const { points, amount, basis } = await evaluateEarn(tx, request, prepared);

      const key: SettleKey = {
        ...target,
        walletId: prepared.wallet.id,
        ...owner,
        direction: 'earn',
        ruleRef: campaignId,
      };

      return [{ key, wanted: { points, amount: points ? amount : 0, basis } }];
    } catch (error) {
      if (!(error instanceof ORPCError) || error.status >= 500) throw error;

      logger.warn(
        { err: error, orgId, ...target, campaignId },
        'campaign earns the record nothing',
      );

      return [];
    }
  });

  return earned.flat();
};

/**
 * The keys the record stands at that it no longer wants: they go to zero. An earning of the same
 * owner under a campaign its stage no longer names stands, as earned points stay until a refund
 * stage takes them back. A record that lost its owner of a key's type (core deleted the contact)
 * leaves that key as it stands until it is cleared: the sale still happened and was paid as it was.
 */
const leftBehind = (
  plan: Plan,
  known: Settlement[],
  wanted: Map<string, Want>,
  spendsOnly: boolean,
) =>
  known.flatMap((row): Want[] => {
    const key = keyOfRow(row);

    if (wanted.has(keyOf(key))) return [];

    const owner = ownerIn(plan.owners, row);

    if (!owner && !plan.cleared) return [];

    if (row.direction === 'earn' && (spendsOnly || (!plan.cleared && sameOwner(row, owner)))) {
      return [];
    }

    return [{ key, wanted: { points: 0, amount: 0 } }];
  });

/**
 * Payments first, freed points before taken ones, then earnings: a record never pays with what
 * it earns itself, as refunding it would take them back from the payment. Earnings taken back
 * come last: they never fail, at worst leaving debt.
 */
const rank = (want: Want, known: Settlement | undefined) => {
  const up = want.wanted.points > (known?.points ?? 0);
  const spend = want.key.direction === 'spend';

  return spend ? (up ? 1 : 0) : up ? 2 : 3;
};

/**
 * The tier the record's amount sets, keeping a higher one where the rule says so. Set once per
 * tier the record sets: a restate that sets the same again leaves a tier a member set by hand.
 */
const applyTier = async (tx: Tx, orgId: string, target: Target, plan: Plan, wallets: Wallet[]) => {
  const rule = plan.tier;
  const wallet = wallets.find((candidate) => candidate.id === rule?.walletId);
  const owner = wallet ? ownerIn(plan.owners, wallet) : null;

  if (!owner || !rule || plan.cleared || !wallet || wallet.tierMeasure) return;

  const outcome = tierForPurchase(wallet.tiers, rule, plan.purchase.totalAmount);

  if ('skip' in outcome) return;

  const key = { ...target, walletId: wallet.id, ...owner };
  const last = await lastRuleTier(tx, key);

  if (last && last.tier === outcome.tier) return;

  try {
    await setOwnerTier(orgId, {
      wallet,
      owner,
      tier: outcome.tier,
      onlyUp: rule.onlyUpgrade,
      target,
    });

    await keepRuleTier(tx, orgId, key, outcome.tier);
  } catch (error) {
    if (!(error instanceof ORPCError) || error.status >= 500) throw error;

    logger.warn({ err: error, orgId, ...target, walletId: wallet.id }, 'tier not set');
  }
};

/**
 * What stands first, then the record: a save releases its leases in the transaction that changes
 * the record, so a released lease is never read with the record from before it. With the wallet
 * of each campaign the record earns under, whose owner type picks the owner.
 */
const standingOf = async (tx: Tx, target: Target) => {
  const known = await settlementsOf(tx, target);
  const plan = await planOf(tx, target);
  const c = loyaltyScoreCampaigns;

  const campaigns = plan.earns.length
    ? await tx.select({ id: c.id, walletId: c.walletId }).from(c).where(inArray(c.id, plan.earns))
    : [];

  return {
    plan,
    known,
    earnWallets: new Map(campaigns.map((campaign) => [campaign.id, campaign.walletId])),
  };
};

type Standing = Awaited<ReturnType<typeof standingOf>>;

/** `restate` under the record's lock, reading and writing on `tx`, which holds it. */
const restateLocked = async (tx: Tx, orgId: string, target: Target, options: RestateOptions) => {
  const standing = await standingOf(tx, target);
  const { plan, known } = standing;

  const asks = plan.owners.length > 0 && (spendsOf(plan).length || plan.earns.length || plan.tier);

  const wallets = asks ? await salesWallets(orgId) : [];
  const earns = options.spendsOnly ? [] : await wantedEarns(tx, orgId, target, standing, wallets);

  const wanted = new Map<string, Want>(
    [...wantedSpends(target, plan, wallets, known), ...earns].map((want) => [
      keyOf(want.key),
      want,
    ]),
  );

  const knownOf = (key: SettleKey) => known.find((row) => keyOf(keyOfRow(row)) === keyOf(key));
  const now = Date.now();

  const leased = (row: Settlement | undefined) =>
    !options.force && row?.wantedAt && now - row.wantedAt.getTime() < LEASE_MS;

  const changes = [
    ...wanted.values(),
    ...leftBehind(plan, known, wanted, Boolean(options.spendsOnly)),
  ]
    .filter(({ key, wanted: want }) => {
      const row = knownOf(key);

      if (leased(row)) return false;

      // A leased key may stand in core at more than its row says: a save paid it, and core's
      // answer was lost. Forced, core is asked again; settling is state based, so it moves only
      // what differs.
      if (options.force && row?.wantedAt) return true;

      return !row || row.points !== want.points || row.amount !== want.amount || row.error !== null;
    })
    .toSorted((a, b) => rank(a, knownOf(a.key)) - rank(b, knownOf(b.key)));

  await mapInSequence(changes, async ({ key, wanted: want, unpayable }) => {
    if (unpayable) {
      await noteRefusal(tx, orgId, key, unpayable);

      return;
    }

    const { refused } = await settleKey(tx, orgId, key, want);

    if (refused) logger.warn({ err: refused, orgId, ...key }, 'core refused the record’s points');
  });

  if (options.force) await dropLeases(tx, known.filter((row) => row.wantedAt).map(keyOfRow));

  if (!options.spendsOnly) await applyTier(tx, orgId, target, plan, wallets);
};

/**
 * Makes core match the record. A refusal stays on its key (`error`) and the rest go on; core out
 * of reach throws, so the job that called it runs again. One at a time per record, on the one
 * connection that holds its lock (`underRecordLock`). Call it outside a transaction.
 */
export const restate = (orgId: string, target: Target, options: RestateOptions = {}) =>
  underRecordLock(orgId, target, (tx) => restateLocked(tx, orgId, target, options));
