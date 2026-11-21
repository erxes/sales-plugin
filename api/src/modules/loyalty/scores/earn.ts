import { ORPCError } from '@orpc/server';
import { and, eq, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { loyaltyEntries } from '#/db/schema/loyalty.ts';
import { coveredProducts } from '#/modules/loyalty/coupons/check.ts';
import { runInOrg } from '#/orpc.ts';
import { mayEarn } from '../eligibility.ts';
import type { Via } from '../events.ts';
import { applyScoreChange } from '../ledger.ts';
import { nextPeriodStart, pendingUntil } from '../periods.ts';
import type { Owner, Wallet } from '../schemas.ts';
import { settleTarget, standing, standingEntry } from '../targets.ts';
import { activeCampaign, type Campaign, ownerBalance } from './campaigns.service.ts';
import { evaluateEarnTable, explainEmptyEarn, hasProducts, type ScoreSkip } from './earnTable.ts';
import type { Purchase } from './schemas.ts';

// Earning under a campaign's table. What needs core (which products a scope covers, who may
// earn) is asked before the transaction (`prepareEarn`); the rest reads and writes in it, and a
// preview runs the very same evaluation, so it can never disagree with what is given.

/** The deal or POS order a purchase is, which keeps one standing entry per campaign. */
export interface EarnTarget {
  targetType: 'deal' | 'pos_order';
  targetId: string;
}

export interface EarnRequest {
  campaignId: string;
  owner: Owner;
  purchase: Purchase;
  /** The rows to use; none: every row. */
  rowKeys?: string[] | null;
  /** None: points given on their own, each time (an automation without a sale). */
  target: EarnTarget | null;
}

/**
 * What core says about the purchase: the items the campaign's restrictions let count, the items
 * each row's products allow, and whether the wallet lets the owner earn. Call it outside a
 * transaction.
 */
export const prepareEarn = async (orgId: string, request: EarnRequest) => {
  const { campaign, wallet } = await runInOrg(orgId, (tx) =>
    activeCampaign(tx, request.campaignId, request.owner),
  );

  const productIds = request.purchase.items.map((item) => item.productId);
  const scoped = productIds.length > 0;

  const rows = await Promise.all(
    campaign.earnTable.rows.flatMap(({ key, conditions: { products } }) =>
      scoped && products && hasProducts(products)
        ? [coveredProducts(orgId, products, productIds).then((set) => [key, set] as const)]
        : [],
    ),
  );

  return {
    eligible: await mayEarn(orgId, wallet, request.owner),
    allowed:
      scoped && hasProducts(campaign.restrictions)
        ? await coveredProducts(orgId, campaign.restrictions, productIds)
        : null,
    rows: new Map(rows),
  };
};

export type Prepared = Awaited<ReturnType<typeof prepareEarn>>;

/** No earning from this campaign is standing on another record. */
const isFirstPurchase = async (
  tx: Tx,
  campaignId: string,
  owner: Owner,
  target: EarnTarget | null,
) => {
  const [earlier] = await tx
    .select({ id: loyaltyEntries.id })
    .from(loyaltyEntries)
    .where(
      and(
        eq(loyaltyEntries.campaignId, campaignId),
        eq(loyaltyEntries.ownerType, owner.ownerType),
        eq(loyaltyEntries.ownerId, owner.ownerId),
        eq(loyaltyEntries.action, 'add'),
        standing,
        target
          ? sql`(${loyaltyEntries.targetType}, ${loyaltyEntries.targetId}) is distinct from (${target.targetType}, ${target.targetId})`
          : undefined,
      ),
    )
    .limit(1);

  return !earlier;
};

const evaluatePurchase = async (
  tx: Tx,
  campaign: Campaign,
  wallet: Wallet,
  request: EarnRequest,
  prepared: Prepared,
) => {
  const { items } = request.purchase;

  const sumOf = (only: Set<string> | null | undefined) =>
    items
      .filter(
        (item) =>
          (!prepared.allowed || prepared.allowed.has(item.productId)) &&
          (!only || only.has(item.productId)) &&
          !(campaign.discountCheck && item.discounted),
      )
      .reduce((sum, item) => sum + item.amount, 0);

  const table = campaign.earnTable;
  const counted = sumOf(null);
  const whole = items.reduce((sum, item) => sum + item.amount, 0);

  const ctx = {
    ratio: wallet.currencyRatio,
    pointValue: wallet.pointValue,
    tier: (await ownerBalance(tx, request.owner, wallet.id)).tier,
    // Without items the purchase counts as a whole.
    totalAmount: items.length ? counted : request.purchase.totalAmount,
    // What was paid with money, for the items that count only.
    paidAmount:
      items.length && whole > 0
        ? (request.purchase.paidAmount * counted) / whole
        : request.purchase.paidAmount,
    scopedAmounts: Object.fromEntries(
      [...prepared.rows].map(([key, set]) => [key, sumOf(set)] as const),
    ),
    source: request.target?.targetType ?? null,
    firstPurchase: table.rows.some((row) => row.conditions.firstPurchase)
      ? await isFirstPurchase(tx, campaign.id, request.owner, request.target)
      : false,
  };

  return {
    earned: evaluateEarnTable(table, ctx, request.rowKeys),
    skips: () => explainEmptyEarn(table, ctx, request.rowKeys),
  };
};

/**
 * When a purchase's points would wait past the wallet's next reset, which clears them first:
 * such points are not given at all.
 */
const heldPastReset = (wallet: Wallet, now = new Date()): ScoreSkip | null => {
  if (wallet.expiryMode !== 'calendar' || wallet.resetPeriod === 'never') return null;

  const availableAt = pendingUntil(wallet, now);

  if (!availableAt) return null;

  const resetsAt = nextPeriodStart(now, wallet.resetPeriod);

  return availableAt >= resetsAt
    ? {
        reason: 'held-past-reset',
        availableAt: availableAt.toISOString(),
        resetsAt: resetsAt.toISOString(),
      }
    : null;
};

const NO_ROWS: ScoreSkip[] = [{ reason: 'no-rows' }];

const NOT_ELIGIBLE: ScoreSkip[] = [{ reason: 'not-eligible' }];

const earnable = async (tx: Tx, request: EarnRequest) => {
  const found = await activeCampaign(tx, request.campaignId, request.owner);

  return { ...found, rows: found.campaign.earnTable.rows.length };
};

/**
 * What the purchase earns, written nowhere; a zero carries its reasons, as an earning that gave
 * nothing would.
 */
export const previewEarn = async (tx: Tx, request: EarnRequest, prepared: Prepared) => {
  const { campaign, wallet, rows } = await earnable(tx, request);

  if (!rows) return { points: 0, skips: NO_ROWS };

  if (!prepared.eligible) return { points: 0, skips: NOT_ELIGIBLE };

  const { earned, skips } = await evaluatePurchase(tx, campaign, wallet, request, prepared);

  if (!earned.total) return { points: 0, skips: skips() };

  const held = request.target ? heldPastReset(wallet) : null;

  return held ? { points: 0, skips: [held] } : { points: earned.total, skips: [] };
};

/**
 * Points the purchase earns under the campaign. For a record one entry stands: earning again
 * after a change moves only the difference, and nothing left takes the standing entry back.
 */
export const earn = async (
  tx: Tx,
  orgId: string,
  request: EarnRequest,
  prepared: Prepared,
  via: Via,
) => {
  const { campaign, wallet, rows } = await earnable(tx, request);

  if (!rows) {
    throw new ORPCError('BAD_REQUEST', {
      message: `Set up the earning table of score campaign "${campaign.title}" first`,
    });
  }

  if (!prepared.eligible) {
    return { entry: null, points: 0, skips: NOT_ELIGIBLE };
  }

  const { target, owner } = request;

  const current = target
    ? await standingEntry(tx, {
        walletId: wallet.id,
        owner,
        campaignId: campaign.id,
        ...target,
        action: 'add',
      })
    : undefined;

  const { earned, skips } = await evaluatePurchase(tx, campaign, wallet, request, prepared);

  if (!earned.total && !current) return { entry: null, points: 0, skips: skips() };

  // Held past the next reset, the points would be cleared before they could be spent.
  const held = earned.total && !current && target ? heldPastReset(wallet) : null;

  if (held) return { entry: null, points: 0, skips: [held] };

  const change = {
    walletId: wallet.id,
    owner,
    campaignId: campaign.id,
    breakdown: earned.breakdown,
    via,
  };

  if (!target) {
    const { entry } = await applyScoreChange(tx, orgId, {
      ...change,
      action: 'add',
      points: earned.total,
    });

    return { entry, points: entry.points, skips: [] };
  }

  const entry = await settleTarget(tx, orgId, {
    ...change,
    ...target,
    action: 'add',
    points: earned.total,
  });

  return { entry, points: entry?.points ?? 0, skips: entry ? [] : skips() };
};
