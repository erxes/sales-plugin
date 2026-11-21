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
// follows what the deal sells; each line keeps it apart from the member's own and the plans'.

const targetOf = (dealId: string): Target => ({ targetType: 'deal', targetId: dealId });

/** Who the deal is for: its customer, else its company. */
const ownerOf = (deal: { customerId: string | null; companyId: string | null }): Owner => {
  if (deal.customerId) return { ownerType: 'customer', ownerId: deal.customerId };

  if (deal.companyId) return { ownerType: 'company', ownerId: deal.companyId };

  return null;
};

/** Who on the deal may hold a coupon given to them: its customer and its company. */
const holdersOf = (deal: { customerId: string | null; companyId: string | null }) => [
  ...(deal.customerId ? [{ ownerType: 'customer' as const, ownerId: deal.customerId }] : []),
  ...(deal.companyId ? [{ ownerType: 'company' as const, ownerId: deal.companyId }] : []),
];

/** The deal's coupon with its code, redeemed or not; undefined without one. */
export const dealCouponUse = async (tx: Tx, dealId: string) => {
  const [use] = await tx
    .select({
      id: couponUses.id,
      couponId: couponUses.couponId,
      code: coupons.code,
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

type Line = typeof dealLines.$inferSelect;

const grossOf = (line: Line) => Math.round(line.quantity * line.unitPrice);

/** The line's money with `couponDiscount` off, on top of its own and the plans' discounts. */
const withCoupon = (line: Line, couponDiscount: number) => ({
  couponDiscount,
  ...lineAmounts({ ...line, couponDiscount }),
});

/**
 * Which lines the coupon covers (used products in the deal's currency it names), the sale's
 * total without the coupon, and the covered lines' gross.
 */
const planLines = (lines: Line[], covered: Set<string>, currency: string) => {
  const inCurrency = lines.filter((line) => line.used && line.currency === currency);

  const planned = lines.map((line) => ({
    line,
    covers:
      inCurrency.includes(line) &&
      !line.bonus &&
      line.productId !== null &&
      covered.has(line.productId),
  }));

  const totalAmount = inCurrency.reduce((sum, line) => sum + withCoupon(line, 0).amount, 0);

  const coveredGross = planned
    .filter(({ covers }) => covers)
    .reduce((sum, { line }) => sum + grossOf(line), 0);

  return { planned, totalAmount, coveredGross };
};

/** Gives each covered line `percent` of its gross off, and every other line none. */
const writeLines = (tx: Tx, planned: ReturnType<typeof planLines>['planned'], percent: number) =>
  Promise.all(
    planned.flatMap(({ line, covers }) => {
      const couponDiscount = covers ? Math.round((grossOf(line) * percent) / 100) : 0;

      return couponDiscount === line.couponDiscount
        ? []
        : [
            tx
              .update(dealLines)
              .set(withCoupon(line, couponDiscount))
              .where(eq(dealLines.id, line.id)),
          ];
    }),
  );

/**
 * Restates the coupon's discount on the deal's lines in one transaction: each covered line gets
 * the coupon's percent of its gross off, every other line none. With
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
    .select({ customerId: deals.customerId, companyId: deals.companyId, currency: deals.currency })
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
    covered,
    deal.currency,
  );

  const owner = ownerOf(deal);

  const checked = code
    ? await checkCoupon(tx, {
        code,
        owner,
        holders: holdersOf(deal),
        totalAmount,
        target: targetOf(dealId),
      })
        .then((found) => ({ ...found, percent: couponPercent(found.campaign, coveredGross) }))
        .catch((error: unknown) => {
          if (mode === 'apply' || !(error instanceof ORPCError) || !use) throw error;

          return { coupon: null, campaign: null, percent: 0 };
        })
    : { coupon: null, campaign: null, percent: 0 };

  await writeLines(tx, planned, checked.percent);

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
export const withoutCoupon = (lines: Line[]) =>
  lines.map((line) => ({ ...line, ...withCoupon(line, 0) }));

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

  await redeemCoupon(tx, {
    code: use.code,
    owner: ownerOf(deal),
    holders: holdersOf(deal),
    target: targetOf(deal.id),
  });
};
