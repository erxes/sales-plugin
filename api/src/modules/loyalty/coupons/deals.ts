import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, isNull } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { coupons, couponUses } from '#/db/schema/coupons.ts';
import { logger } from '#/logger.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import { lineAmounts, lockDeal, refreshTotals } from '#/modules/deals/lines.service.ts';
import { assertStageAllows } from '#/modules/pipelines/visibility.ts';
import {
  checkCoupon,
  checkedOf,
  couponOf,
  couponPercent,
  coveredProducts,
  type Owner,
  redeemCoupon,
  type Target,
} from './check.ts';

// A deal's coupon takes its discount off the deal's lines while the deal is open, and is
// redeemed when the deal is won. The discount is restated whenever the lines change, so it
// follows what the deal sells; the percent it added to each line is kept with the coupon, and
// a member's own discount stays under it.

const targetOf = (dealId: string): Target => ({ targetType: 'deal', targetId: dealId });

/** Who the deal is for: its customer, else its company. */
const ownerOf = (deal: { customerId: string | null; companyId: string | null }): Owner => {
  if (deal.customerId) return { ownerType: 'customer', ownerId: deal.customerId };

  if (deal.companyId) return { ownerType: 'company', ownerId: deal.companyId };

  return null;
};

/** The deal's coupon with its code, redeemed or not; undefined without one. */
export const dealCouponUse = async (tx: Tx, dealId: string) => {
  const [use] = await tx
    .select({
      id: couponUses.id,
      couponId: couponUses.couponId,
      code: coupons.code,
      lineDiscounts: couponUses.lineDiscounts,
      redeemedAt: couponUses.redeemedAt,
    })
    .from(couponUses)
    .innerJoin(coupons, eq(coupons.id, couponUses.couponId))
    .where(and(eq(couponUses.targetType, 'deal'), eq(couponUses.targetId, dealId)));

  return use;
};

const productsOf = async (tx: Tx, dealId: string) => {
  const rows = await tx
    .select({ productId: dealLines.productId })
    .from(dealLines)
    .where(eq(dealLines.dealId, dealId));

  return [...new Set(rows.flatMap((row) => (row.productId ? [row.productId] : [])))];
};

const round = (percent: number) => Math.round(percent * 1_000_000) / 1_000_000;

type Line = typeof dealLines.$inferSelect;

/** A line whose discount comes from its percent; a fixed discount is the member's own and stays. */
/** A line's amounts at `percent`, keeping what pricing plans took off on top. */
const atPercent = (line: Line, percent: number) =>
  lineAmounts({
    ...line,
    discount:
      Math.round((Math.round(line.quantity * line.unitPrice) * percent) / 100) +
      line.pricingDiscount,
    discountPercent: percent,
  });

const byPercent = (line: Line) => atPercent(line, line.discountPercent).discount === line.discount;

/** Each line with its own percent (without the coupon's) and whether the coupon covers it. */
const planLines = (lines: Line[], recorded: Record<string, number>, covered: Set<string>) => {
  const planned = lines.map((line) => ({
    line,
    own: round(Math.max(0, line.discountPercent - (recorded[line.id] ?? 0))),
    covers: line.used && line.productId !== null && covered.has(line.productId) && byPercent(line),
  }));

  // The sale's total and the covered lines' gross, as they stand without the coupon.
  const totalAmount = planned
    .filter(({ line }) => line.used)
    .reduce(
      (sum, { line, own }) => sum + (byPercent(line) ? atPercent(line, own).amount : line.amount),
      0,
    );

  const coveredGross = planned
    .filter(({ covers }) => covers)
    .reduce((sum, { line }) => sum + Math.round(line.quantity * line.unitPrice), 0);

  return { planned, totalAmount, coveredGross };
};

/** Gives each covered line `percent` on top of its own; returns what the coupon added to each. */
const writeLines = async (
  tx: Tx,
  planned: ReturnType<typeof planLines>['planned'],
  couponPercentOff: number,
) => {
  const added = planned.map(({ line, own, covers }) => {
    const percent = covers ? round(Math.min(100, own + couponPercentOff)) : own;

    return { line, own, percent };
  });

  await Promise.all(
    added
      .filter(({ line, percent }) => percent !== line.discountPercent)
      .map(({ line, percent }) =>
        tx
          .update(dealLines)
          .set({
            discountPercent: percent,
            ...atPercent(line, percent),
          })
          .where(eq(dealLines.id, line.id)),
      ),
  );

  return Object.fromEntries(
    added
      .filter(({ own, percent }) => percent > own)
      .map(({ line, own, percent }) => [line.id, round(percent - own)]),
  );
};

/**
 * Restates the coupon's discount on the deal's lines in one transaction: each covered line gets
 * the coupon's percent on top of its own, every other line goes back to its own. With
 * `mode: 'apply'` a coupon the deal can't use is refused; while restating it only loses its
 * discount, and the code stays for when the deal can use it again. No code clears it.
 */
const restate = async (
  tx: Tx,
  orgId: string,
  dealId: string,
  code: string | null,
  covered: Set<string>,
  mode: 'apply' | 'restate',
) => {
  await lockDeal(tx, dealId);

  const [deal] = await tx
    .select({ customerId: deals.customerId, companyId: deals.companyId })
    .from(deals)
    .where(eq(deals.id, dealId));

  if (!deal) throw new ORPCError('NOT_FOUND', { message: 'No such deal' });

  const use = await dealCouponUse(tx, dealId);

  if (use?.redeemedAt && use.code !== code) {
    throw new ORPCError('CONFLICT', {
      message: `The deal used coupon ${use.code} when it was won, so it stays`,
    });
  }

  const { planned, totalAmount, coveredGross } = planLines(
    await tx.select().from(dealLines).where(eq(dealLines.dealId, dealId)),
    use?.lineDiscounts ?? {},
    covered,
  );

  const owner = ownerOf(deal);

  const checked = code
    ? await checkCoupon(tx, { code, owner, totalAmount, target: targetOf(dealId) })
        .then((found) => ({ ...found, percent: couponPercent(found.campaign, coveredGross) }))
        .catch((error: unknown) => {
          if (mode === 'apply' || !(error instanceof ORPCError) || !use) throw error;

          return { coupon: null, campaign: null, percent: 0 };
        })
    : { coupon: null, campaign: null, percent: 0 };

  const lineDiscounts = await writeLines(tx, planned, checked.percent);

  await refreshTotals(tx, dealId);

  const couponId = checked.coupon?.id ?? use?.couponId;

  if (!code || !couponId) {
    await tx
      .delete(couponUses)
      .where(
        and(
          eq(couponUses.targetType, 'deal'),
          eq(couponUses.targetId, dealId),
          isNull(couponUses.redeemedAt),
        ),
      );

    return null;
  }

  const values = {
    couponId,
    ownerType: owner?.ownerType ?? null,
    ownerId: owner?.ownerId ?? null,
    lineDiscounts,
  };

  await tx
    .insert(couponUses)
    .values({ ...values, ...targetOf(dealId), orgId })
    .onConflictDoUpdate({
      target: [couponUses.orgId, couponUses.targetType, couponUses.targetId],
      set: values,
    });

  return checked.coupon && checked.campaign ? checkedOf(checked.coupon, checked.campaign) : null;
};

/** The deal's lines without its coupon's discount, as a copy of the deal starts with no coupon. */
export const withoutCoupon = async (tx: Tx, dealId: string, lines: Line[]) => {
  const recorded = (await dealCouponUse(tx, dealId))?.lineDiscounts ?? {};

  return lines.map((line) => {
    const added = recorded[line.id];

    if (!added) return line;

    const discountPercent = round(Math.max(0, line.discountPercent - added));

    return {
      ...line,
      discountPercent,
      ...atPercent(line, discountPercent),
    };
  });
};

/**
 * Puts the coupon with `code` on the deal, or takes it off with null, and restates the deal's
 * lines. Refuses a code the deal can't use, and a change once the deal has redeemed its coupon.
 * Reads core's products outside the transactions.
 */
export const setDealCoupon = async (member: PluginMember, dealId: string, code: string | null) => {
  const { restrictions, productIds } = await withOrg(member.orgId, async (tx) => {
    const { stage } = await dealFor(tx, member, dealId);

    assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');

    return {
      restrictions: code ? (await couponOf(tx, code)).campaign.restrictions : null,
      productIds: await productsOf(tx, dealId),
    };
  });

  const covered = restrictions
    ? await coveredProducts(member.orgId, restrictions, productIds)
    : new Set<string>();

  return withOrg(member.orgId, (tx) => restate(tx, member.orgId, dealId, code, covered, 'apply'));
};

/** Restates the deal's coupon after its lines changed; a deal without one is left alone. */
export const restateDealCoupon = async (orgId: string, dealId: string) => {
  const found = await withOrg(orgId, async (tx) => {
    const use = await dealCouponUse(tx, dealId);

    if (!use) return null;

    const { campaign } = await couponOf(tx, use.code);

    return {
      code: use.code,
      restrictions: campaign.restrictions,
      productIds: await productsOf(tx, dealId),
    };
  });

  if (!found) return;

  const covered = await coveredProducts(orgId, found.restrictions, found.productIds);

  await withOrg(orgId, (tx) => restate(tx, orgId, dealId, found.code, covered, 'restate'));
};

/** For a line change's follow-up: a failure is logged, and the next change restates again. */
export const restateDealCouponQuietly = (orgId: string, dealId: string) =>
  restateDealCoupon(orgId, dealId).catch((error: unknown) => {
    logger.warn({ err: error, orgId, dealId }, 'deal coupon not restated');
  });

/**
 * A deal entering a won stage redeems its coupon: one use, in the move's transaction, so a
 * coupon used up meanwhile refuses the move. Winning it again uses nothing more.
 */
export const redeemDealCoupon = async (
  tx: Tx,
  deal: { id: string; customerId: string | null; companyId: string | null },
  stage: { probability: string },
) => {
  if (stage.probability !== 'won') return;

  const use = await dealCouponUse(tx, deal.id);

  if (!use || use.redeemedAt) return;

  await redeemCoupon(tx, { code: use.code, owner: ownerOf(deal), target: targetOf(deal.id) });
};
