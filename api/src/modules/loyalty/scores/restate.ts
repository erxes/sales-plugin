import { ORPCError } from '@orpc/server';
import { inArray } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyScoreCampaigns } from '#/db/schema/scores.ts';
import { logger } from '#/logger.ts';
import { mapInSequence } from '#/modules/shared.ts';
import type { Owner } from '../schemas.ts';
import { keepRuleTier, lastRuleTier, setOwnerTier } from '../tiers.ts';
import { pointsPaying, salesWallets, type Wallet } from '../wallets.ts';
import { tierForPurchase } from './bands.ts';
import { activeCampaign } from './campaigns.service.ts';
import { type EarnRequest, evaluateEarn, prepareCampaignEarn } from './earn.ts';
import { type Plan, planOf, spendsOf } from './plan.ts';
import { ownerIn } from './purchases.ts';
import {
  committedOf,
  dropLeases,
  keyOf,
  LEASE_MS,
  lockOwners,
  noteRefusal,
  type Settlement,
  type SettleKey,
  settleKey,
  settlementsOf,
  type Target,
  TILL_HOLD_MS,
  underRecordLock,
  type Wanted,
} from './settlements.ts';
import { tillPointsReturned } from './tillHolds.ts';

// Restating a record: core is made to match what the record stands for now (`plan.ts`). Each
// key core's settle knows (wallet, owner, direction, campaign) is set to what the record wants;
// keys the record no longer has go to zero. Payments come first (`rank`).

export interface RestateOptions {
  /** Also the payments a save leased just now: that save failed. */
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
 * What the record pays from each wallet, in the wallet's points: priced from what its key stood at
 * for the record as committed (`pointsPaying`), so a payment keeps what it cost, a lowered one
 * gives back the part taken off at that price, and only a raise pays at the wallet's price now.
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

    const wanted = {
      points: pointsPaying(committedOf(row), spend.amount, wallet),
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
 * Whether a key the record no longer wants stands as it is. An earning of the same owner under a
 * campaign its stage no longer names stands, as earned points stay until a refund stage takes them
 * back. A key whose owner core deleted stands until the record is cleared: the sale still happened
 * and was paid as it was. Of an owner a member took off, the payment stands while the record still
 * pays from its wallet, and the earning goes.
 */
const stands = (plan: Plan, row: Settlement, spendsOnly: boolean) => {
  if (row.direction === 'earn' && spendsOnly) return true;

  if (plan.cleared) return false;

  const owner = ownerIn(plan.owners, row);

  if (owner) return row.direction === 'earn' && sameOwner(row, owner);

  if (row.ownerDeletedAt) return true;

  return (
    row.direction === 'spend' &&
    plan.spends.some((spend) => spend.walletId === row.walletId && spend.amount > 0)
  );
};

/** The keys the record stands at that it no longer wants and that don't stand: they go to zero. */
const leftBehind = (
  plan: Plan,
  known: Settlement[],
  wanted: Map<string, Want>,
  spendsOnly: boolean,
) =>
  known.flatMap((row): Want[] =>
    wanted.has(keyOf(keyOfRow(row))) || stands(plan, row, spendsOnly)
      ? []
      : [{ key: keyOfRow(row), wanted: { points: 0, amount: 0 } }],
  );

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
 * of each campaign the record earns under, whose owner type picks the owner, and the campaigns
 * that give a first purchase more.
 */
const standingOf = async (tx: Tx, target: Target) => {
  const known = await settlementsOf(tx, target);
  const plan = await planOf(tx, target);
  const c = loyaltyScoreCampaigns;

  const campaigns = plan.earns.length
    ? await tx
        .select({ id: c.id, walletId: c.walletId, earnTable: c.earnTable })
        .from(c)
        .where(inArray(c.id, plan.earns))
    : [];

  return {
    plan,
    known,
    earnWallets: new Map(campaigns.map((campaign) => [campaign.id, campaign.walletId])),
    firstPurchases: campaigns.flatMap(({ id, earnTable }) =>
      earnTable.rows.some((row) => row.conditions.firstPurchase) ? [id] : [],
    ),
  };
};

type Standing = Awaited<ReturnType<typeof standingOf>>;

/**
 * Whether the restate takes over a leased key: its save owns it for `LEASE_MS`, a till for
 * `TILL_HOLD_MS` while the sale is at the till; past that, or forced, it is the restate's. Core is
 * asked again, as it may hold more than the row says (a save paid it and core's answer was lost);
 * settling is state based, so it moves only what differs.
 */
const takenOver = (plan: Plan, options: RestateOptions, now: number) => {
  const owned = plan.atTill ? TILL_HOLD_MS : LEASE_MS;

  return (row: Settlement) =>
    row.wantedAt !== null && (Boolean(options.force) || now - row.wantedAt.getTime() >= owned);
};

/** Sets one key in core; the points of a sale still at its till that go back are told. */
const settleChange = async (
  tx: Tx,
  orgId: string,
  plan: Plan,
  row: Settlement | undefined,
  { key, wanted, unpayable }: Want,
) => {
  if (unpayable) {
    await noteRefusal(tx, orgId, key, unpayable);

    return;
  }

  const { refused, points } = await settleKey(tx, orgId, key, wanted);

  if (refused) {
    logger.warn({ err: refused, orgId, ...key }, 'core refused the record’s points');

    return;
  }

  // A sale still at its till wants nothing: what its till took went back.
  if (plan.atTill && row && row.points > 0 && points === 0) {
    await tillPointsReturned(tx, orgId, row);
  }
};

/**
 * Whether the record decides it is an owner's first purchase now: it earns under a campaign that
 * gives one more, and hasn't earned there with the basis that decided it.
 */
const decidesFirstPurchase = ({ plan, known, firstPurchases }: Standing) =>
  firstPurchases.some(
    (campaignId) =>
      !known.some((row) => row.direction === 'earn' && row.ruleRef === campaignId && row.earnBasis),
  ) && !plan.cleared;

/** `restate` under the record's lock, reading and writing on `tx`, which holds it. */
const restateLocked = async (tx: Tx, orgId: string, target: Target, options: RestateOptions) => {
  const standing = await standingOf(tx, target);
  const { plan, known } = standing;

  // Two first purchases of an owner restated at once: the second sees what the first earned.
  if (!options.spendsOnly && decidesFirstPurchase(standing)) await lockOwners(tx, plan.owners);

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
  const overtakes = takenOver(plan, options, Date.now());

  const changes = [
    ...wanted.values(),
    ...leftBehind(plan, known, wanted, Boolean(options.spendsOnly)),
  ]
    .filter(({ key, wanted: want }) => {
      const row = knownOf(key);

      if (row?.wantedAt) return overtakes(row);

      return !row || row.points !== want.points || row.amount !== want.amount || row.error !== null;
    })
    .toSorted((a, b) => rank(a, knownOf(a.key)) - rank(b, knownOf(b.key)));

  await mapInSequence(changes, (change) =>
    settleChange(tx, orgId, plan, knownOf(change.key), change),
  );

  await dropLeases(
    tx,
    known.flatMap((row) =>
      row.wantedAt && overtakes(row) ? [{ key: keyOfRow(row), wantedAt: row.wantedAt }] : [],
    ),
  );

  if (!options.spendsOnly) await applyTier(tx, orgId, target, plan, wallets);
};

/**
 * Makes core match the record. A refusal stays on its key (`error`) and the rest go on; core out
 * of reach throws, so the job that called it runs again. One at a time per record, on the one
 * connection that holds its lock (`underRecordLock`). Call it outside a transaction.
 */
export const restate = (orgId: string, target: Target, options: RestateOptions = {}) =>
  underRecordLock(orgId, target, (tx) => restateLocked(tx, orgId, target, options));
