import { passCoreError } from '@erxes/plugin-sdk';
import { and, eq, gt, sql } from 'drizzle-orm';
import { core } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { type EarnBasis, loyaltySalePoints } from '#/db/schema/loyalty.ts';
import { coveredProducts } from '#/modules/loyalty/coupons/check.ts';
import { liveProgram, type Program, salesPrograms } from '../programs.ts';
import type { PointOwner } from '../schemas.ts';
import { ownerTier } from '../tiers.ts';
import { activeCampaign, type Campaign } from './campaigns.service.ts';
import { evaluateEarnTable, explainEmptyEarn, hasProducts, type ScoreSkip } from './earnTable.ts';
import type { Purchase } from './schemas.ts';
import type { Target } from './standing.ts';

// What a purchase earns under a campaign's table. What needs core (the programme, the owner's
// tier, which products a scope covers, who may earn) is asked first (`prepareCampaignEarn`); the
// rest reads in a transaction. A preview runs the very same evaluation, so it never disagrees with
// what a record earns.

export interface EarnRequest {
  campaignId: string;
  owner: PointOwner;
  purchase: Purchase;
  /** The rows to use; none: those it first earned under (`basis`), else every row. */
  rowKeys?: string[] | null;
  /** None: points given on their own (an automation without a sale). */
  target: Target | null;
  /** What the record first earned with under the campaign: kept, so it earns what it earned. */
  basis?: EarnBasis | null;
}

/** Whether the owner may earn: everyone, or the members of the campaign's segment. */
const inSegment = async (orgId: string, campaign: Campaign, owner: PointOwner) => {
  if (!campaign.earnSegmentId) return true;

  const { recordIds } = await core
    .forOrg(orgId)
    .views.matches({ viewId: campaign.earnSegmentId, recordIds: [owner.ownerId] })
    .catch(passCoreError('segments'));

  return recordIds.includes(owner.ownerId);
};

/**
 * What core says about the purchase under the campaign (`activeCampaign`): its programme and the
 * owner's tier in it, the items the campaign's restrictions let count, the items each row's
 * products allow, and whether the owner is in the campaign's segment. `programs` saves asking
 * core for them again. It reads nothing of sales.
 */
export const prepareCampaignEarn = async (
  orgId: string,
  campaign: Campaign,
  request: EarnRequest,
  programs?: Program[],
) => {
  const program = liveProgram(programs ?? (await salesPrograms(orgId)), campaign.programId);
  const productIds = request.purchase.items.map((item) => item.productId);
  const scoped = productIds.length > 0;

  const rows = await Promise.all(
    campaign.earnTable.rows.flatMap(({ key, conditions: { products } }) =>
      scoped && products && hasProducts(products)
        ? [coveredProducts(orgId, products, productIds).then((set) => [key, set] as const)]
        : [],
    ),
  );

  // A purchase that earned before keeps the tier and segment it earned with: neither a tier its
  // own purchase reached since nor a segment the owner left changes what it earned.
  const basis = request.basis;

  return {
    campaign,
    program,
    tier: basis ? basis.tier : await ownerTier(orgId, program, request.owner),
    eligible: basis ? basis.eligible : await inSegment(orgId, campaign, request.owner),
    allowed:
      scoped && hasProducts(campaign.restrictions)
        ? await coveredProducts(orgId, campaign.restrictions, productIds)
        : null,
    rows: new Map(rows),
  };
};

/** `prepareCampaignEarn` for the request's campaign, read first. Call it outside a transaction. */
export const prepareEarn = async (orgId: string, request: EarnRequest, programs?: Program[]) =>
  prepareCampaignEarn(
    orgId,
    await withOrg(orgId, (tx) => activeCampaign(tx, request.campaignId)),
    request,
    programs,
  );

export type Prepared = Awaited<ReturnType<typeof prepareCampaignEarn>>;

/** No other record of the owner earns under the campaign. */
const isFirstPurchase = async (tx: Tx, request: EarnRequest) => {
  const p = loyaltySalePoints;
  const target = request.target;

  const [earlier] = await tx
    .select({ id: p.id })
    .from(p)
    .where(
      and(
        eq(p.kind, 'earn'),
        eq(p.ref, request.campaignId),
        eq(p.ownerType, request.owner.ownerType),
        eq(p.ownerId, request.owner.ownerId),
        gt(p.points, 0),
        target
          ? sql`(${p.targetType}, ${p.targetId}) is distinct from (${target.targetType}, ${target.targetId})`
          : undefined,
      ),
    )
    .limit(1);

  return !earlier;
};

const NO_ROWS: ScoreSkip[] = [{ reason: 'no-rows' }];

const NOT_ELIGIBLE: ScoreSkip[] = [{ reason: 'not-eligible' }];

/**
 * What the purchase earns under the campaign, written nowhere: whole points, the purchase amount
 * they count, how the rows counted them, the basis they were worked out with, and why a zero is
 * one.
 */
export const evaluateEarn = async (tx: Tx, request: EarnRequest, prepared: Prepared) => {
  const { campaign, program } = prepared;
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
    ratio: campaign.moneyPerPoint ?? program.pointValue,
    pointValue: program.pointValue,
    tier: prepared.tier,
    // Without items the purchase counts as a whole.
    totalAmount: items.length ? counted : totalAmount,
    // What was paid with money, for the items that count only.
    paidAmount: items.length && whole > 0 ? (paidAmount * counted) / whole : paidAmount,
    scopedAmounts: Object.fromEntries(
      [...prepared.rows].map(([key, set]) => [key, sumOf(set)] as const),
    ),
    source: request.target?.targetType ?? null,
    // Decided when the purchase first earns, and kept: a later purchase never makes it a later one.
    firstPurchase:
      request.basis?.firstPurchase ??
      (table.rows.some((row) => row.conditions.firstPurchase)
        ? await isFirstPurchase(tx, request)
        : false),
  };

  // An automation's rows stay the ones it earns under: a restate earns what the step earned.
  const rowKeys = request.rowKeys ?? request.basis?.rowKeys ?? null;

  const basis: EarnBasis = {
    firstPurchase: ctx.firstPurchase,
    tier: prepared.tier,
    eligible: prepared.eligible,
    rowKeys,
  };

  const earned = evaluateEarnTable(table, ctx, rowKeys);
  const amount = Math.round(ctx.totalAmount);

  if (!earned.total) {
    return {
      points: 0,
      amount,
      breakdown: [],
      skips: explainEmptyEarn(table, ctx, rowKeys),
      basis,
    };
  }

  return { points: earned.total, amount, breakdown: earned.breakdown, skips: [], basis };
};

/** `evaluateEarn` in its own transaction: what a purchase would earn, saving nothing. */
export const previewEarn = (orgId: string, request: EarnRequest, prepared: Prepared) =>
  withOrg(orgId, (tx) => evaluateEarn(tx, request, prepared));
