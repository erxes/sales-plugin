import { passCoreError } from '@erxes/plugin-sdk';
import { and, eq, gt, sql } from 'drizzle-orm';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { type EarnBasis, loyaltySettlements } from '#/db/schema/loyalty.ts';
import { coveredProducts } from '#/modules/loyalty/coupons/check.ts';
import type { Owner } from '../schemas.ts';
import { liveWallet, salesWallets, type Wallet, walletPoints } from '../wallets.ts';
import { activeCampaign, type Campaign } from './campaigns.service.ts';
import { evaluateEarnTable, explainEmptyEarn, hasProducts, type ScoreSkip } from './earnTable.ts';
import type { Purchase } from './schemas.ts';

// What a purchase earns under a campaign's table. What needs core (the wallet, the owner's tier,
// which products a scope covers, who may earn) is asked before the transaction (`prepareEarn`),
// or under a record's lock (`prepareCampaignEarn`); the rest reads in it. A preview runs the
// very same evaluation, so it never disagrees with what a record settles.

/** The deal or POS order a purchase is: core keeps one standing earning per campaign for it. */
interface EarnTarget {
  targetType: 'deal' | 'pos_order';
  targetId: string;
}

export interface EarnRequest {
  campaignId: string;
  owner: Owner;
  purchase: Purchase;
  /** The rows to use; none: every row. */
  rowKeys?: string[] | null;
  /** None: points given on their own (an automation without a sale). */
  target: EarnTarget | null;
  /** What the key first earned with: kept, so the purchase earns what it earned. */
  basis?: EarnBasis | null;
}

/** The owner's tier in the wallet, as core holds it. */
const tierOf = async (orgId: string, owner: Owner, walletId: string) => {
  const { data } = await core
    .forOrg(orgId)
    .loyalty.balance({ ...owner, walletId })
    .catch(passCoreError('loyalty'));

  return data[0]?.tier ?? null;
};

/** Whether the owner may earn: everyone, or the members of the campaign's segment. */
const inSegment = async (orgId: string, campaign: Campaign, owner: Owner) => {
  if (!campaign.earnSegmentId) return true;

  const { recordIds } = await core
    .forOrg(orgId)
    .views.matches({ viewId: campaign.earnSegmentId, recordIds: [owner.ownerId] })
    .catch(passCoreError('segments'));

  return recordIds.includes(owner.ownerId);
};

/**
 * What core says about the purchase under the campaign (`activeCampaign`): its wallet and the
 * owner's tier in it, the items the campaign's restrictions let count, the items each row's
 * products allow, and whether the owner is in the campaign's segment. `wallets` saves asking core
 * for them again. It reads nothing of sales.
 */
export const prepareCampaignEarn = async (
  orgId: string,
  campaign: Campaign,
  request: EarnRequest,
  wallets?: Wallet[],
) => {
  const wallet = liveWallet(
    wallets ?? (await salesWallets(orgId)),
    campaign.walletId,
    request.owner.ownerType,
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

  // A key that earned before keeps the tier and segment it earned with: neither a tier its own
  // purchase reached since nor a segment the owner left changes what it earned.
  const basis = request.basis;

  return {
    campaign,
    wallet,
    tier: basis ? basis.tier : await tierOf(orgId, request.owner, wallet.id),
    eligible: basis ? basis.eligible : await inSegment(orgId, campaign, request.owner),
    allowed:
      scoped && hasProducts(campaign.restrictions)
        ? await coveredProducts(orgId, campaign.restrictions, productIds)
        : null,
    rows: new Map(rows),
  };
};

/** `prepareCampaignEarn` for the request's campaign, read first. Call it outside a transaction. */
export const prepareEarn = async (orgId: string, request: EarnRequest, wallets?: Wallet[]) =>
  prepareCampaignEarn(
    orgId,
    await withOrg(orgId, (tx) => activeCampaign(tx, request.campaignId)),
    request,
    wallets,
  );

export type Prepared = Awaited<ReturnType<typeof prepareCampaignEarn>>;

/** No earning of this campaign stands for the owner on another record. */
const isFirstPurchase = async (tx: Tx, request: EarnRequest) => {
  const target = request.target;

  const [earlier] = await tx
    .select({ id: loyaltySettlements.id })
    .from(loyaltySettlements)
    .where(
      and(
        eq(loyaltySettlements.ownerType, request.owner.ownerType),
        eq(loyaltySettlements.ownerId, request.owner.ownerId),
        eq(loyaltySettlements.ruleRef, request.campaignId),
        eq(loyaltySettlements.direction, 'earn'),
        gt(loyaltySettlements.points, 0),
        target
          ? sql`(${loyaltySettlements.targetType}, ${loyaltySettlements.targetId}) is distinct from (${target.targetType}, ${target.targetId})`
          : undefined,
      ),
    )
    .limit(1);

  return !earlier;
};

const NO_ROWS: ScoreSkip[] = [{ reason: 'no-rows' }];

const NOT_ELIGIBLE: ScoreSkip[] = [{ reason: 'not-eligible' }];

/**
 * What the purchase earns under the campaign, written nowhere: the points in the wallet's
 * precision (rounded down, as core counts them), the purchase amount they count, how the rows
 * counted them, and why a zero is one.
 */
export const evaluateEarn = async (tx: Tx, request: EarnRequest, prepared: Prepared) => {
  const { campaign, wallet } = prepared;
  const table = campaign.earnTable;
  const { items, totalAmount, paidAmount } = request.purchase;
  const nothing = { points: 0, amount: totalAmount, breakdown: [], basis: null };

  if (!table.rows.length) return { ...nothing, skips: NO_ROWS };

  if (!prepared.eligible) return { ...nothing, skips: NOT_ELIGIBLE };

  const sumOf = (only: Set<string> | null | undefined) =>
    items
      .filter(
        (item) =>
          (!prepared.allowed || prepared.allowed.has(item.productId)) &&
          (!only || only.has(item.productId)) &&
          !(campaign.discountCheck && item.discounted),
      )
      .reduce((sum, item) => sum + item.amount, 0);

  const counted = sumOf(null);
  const whole = items.reduce((sum, item) => sum + item.amount, 0);

  const ctx = {
    ratio: wallet.currencyRatio,
    pointValue: wallet.pointValue,
    tier: prepared.tier,
    // Without items the purchase counts as a whole.
    totalAmount: items.length ? counted : totalAmount,
    // What was paid with money, for the items that count only.
    paidAmount: items.length && whole > 0 ? (paidAmount * counted) / whole : paidAmount,
    scopedAmounts: Object.fromEntries(
      [...prepared.rows].map(([key, set]) => [key, sumOf(set)] as const),
    ),
    source: request.target?.targetType ?? null,
    // Decided when the key first earns, and kept: a later purchase never makes this one later.
    firstPurchase:
      request.basis?.firstPurchase ??
      (table.rows.some((row) => row.conditions.firstPurchase)
        ? await isFirstPurchase(tx, request)
        : false),
  };

  const basis: EarnBasis = {
    firstPurchase: ctx.firstPurchase,
    tier: prepared.tier,
    eligible: prepared.eligible,
  };

  const earned = evaluateEarnTable(table, ctx, request.rowKeys);
  const points = walletPoints(earned.total, wallet);
  const amount = Math.round(ctx.totalAmount);

  if (!points) {
    return {
      points: 0,
      amount,
      breakdown: [],
      skips: explainEmptyEarn(table, ctx, request.rowKeys),
      basis,
    };
  }

  return { points, amount, breakdown: earned.breakdown, skips: [], basis };
};

/** `evaluateEarn` in its own transaction: what a purchase would earn, saving nothing. */
export const previewEarn = (orgId: string, request: EarnRequest, prepared: Prepared) =>
  withOrg(orgId, (tx) => evaluateEarn(tx, request, prepared));
