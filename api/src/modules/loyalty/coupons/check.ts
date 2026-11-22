import { ORPCError } from '@orpc/server';
import { and, count, eq, isNotNull, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import {
  type COUPON_TARGETS,
  couponCampaigns,
  type CouponRestrictions,
  coupons,
  couponUses,
} from '#/db/schema/coupons.ts';
import { categoryTree, lookupProducts } from '#/modules/deals/catalog.ts';
import { moneyText } from '#/modules/pricing/rules.ts';

export type Target = { targetType: (typeof COUPON_TARGETS)[number]; targetId: string };

export type Owner = { ownerType: 'customer' | 'company' | 'user'; ownerId: string } | null;

type Campaign = typeof couponCampaigns.$inferSelect;

type Coupon = typeof coupons.$inferSelect;

const refuse = (message: string) => new ORPCError('BAD_REQUEST', { message });

/** The coupon with `code` and its campaign, or BAD_REQUEST; `lock` holds it until the transaction ends. */
export const couponOf = async (tx: Tx, code: string, lock = false) => {
  const query = tx
    .select({ coupon: coupons, campaign: couponCampaigns })
    .from(coupons)
    .innerJoin(couponCampaigns, eq(couponCampaigns.id, coupons.campaignId))
    .where(eq(coupons.code, code));

  const [found] = await (lock ? query.for('update', { of: coupons }) : query);

  if (!found) throw refuse('Invalid coupon code');

  return found;
};

/** Whether the coupon was already redeemed on the target: using it there again is no new use. */
const redeemedOn = async (tx: Tx, coupon: Coupon, target: Target | undefined) => {
  if (!target) return false;

  const [use] = await tx
    .select({ id: couponUses.id })
    .from(couponUses)
    .where(
      and(
        eq(couponUses.couponId, coupon.id),
        eq(couponUses.targetType, target.targetType),
        eq(couponUses.targetId, target.targetId),
        isNotNull(couponUses.redeemedAt),
      ),
    );

  return Boolean(use);
};

const OWNER_WORDS = { customer: 'customer', company: 'company', user: 'team member' } as const;

/** What a sale takes off: a coupon or a voucher. */
type Offer = 'coupon' | 'voucher';

/**
 * A coupon or voucher given to someone (by an assignment, or bought with their points) works only
 * on their sales: `holders` are the sale's customer, company or member.
 */
export const assertHolder = (
  what: Offer,
  owner: { ownerType: NonNullable<Owner>['ownerType'] | null; ownerId: string | null },
  holders: NonNullable<Owner>[],
) => {
  if (!owner.ownerType || !owner.ownerId) return;

  const sameType = holders.filter((holder) => holder.ownerType === owner.ownerType);

  if (sameType.some((holder) => holder.ownerId === owner.ownerId)) return;

  const who = OWNER_WORDS[owner.ownerType];

  throw refuse(
    sameType.length
      ? `This ${what} belongs to another ${who}: only their sales can use it`
      : `This ${what} belongs to one ${who}: add them to the sale to use it`,
  );
};

/** A sale's total in its currency's smallest unit, as spend limits are kept, and that currency. */
export type Spend = { totalAmount: number; currency: string };

/**
 * Refuses a sale whose total is outside the spend the restrictions allow; no total given, no
 * check. An empty sale's total is 0, which a minimum spend refuses.
 */
export const assertSpend = (
  what: Offer,
  restrictions: Pick<CouponRestrictions, 'minimumSpend' | 'maximumSpend'>,
  spend: Spend | undefined,
) => {
  if (spend === undefined) return;

  const { minimumSpend, maximumSpend } = restrictions;
  const { totalAmount, currency } = spend;

  if (maximumSpend !== null && maximumSpend < totalAmount) {
    throw refuse(`This ${what} allows a maximum spend of ${moneyText(maximumSpend, currency)}`);
  }

  if (minimumSpend !== null && minimumSpend > totalAmount) {
    throw refuse(`This ${what} requires a minimum spend of ${moneyText(minimumSpend, currency)}`);
  }
};

const usesBy = async (tx: Tx, coupon: Coupon, owner: NonNullable<Owner>) => {
  const [row] = await tx
    .select({ uses: count() })
    .from(couponUses)
    .where(
      and(
        eq(couponUses.couponId, coupon.id),
        eq(couponUses.ownerType, owner.ownerType),
        eq(couponUses.ownerId, owner.ownerId),
        isNotNull(couponUses.redeemedAt),
      ),
    );

  return row?.uses ?? 0;
};

/**
 * Refuses a coupon the sale can't use: given to someone else, used up, used up by this customer,
 * outside its campaign's dates, its campaign not active, or the sale's total outside the spend it
 * allows. A coupon already redeemed on the target passes its limits there. `holders` are who on
 * the sale may hold a coupon given to them (a deal's customer and company); by default `owner`.
 * Returns the coupon and its campaign.
 */
export const checkCoupon = async (
  tx: Tx,
  input: {
    code: string;
    owner: Owner;
    holders?: NonNullable<Owner>[];
    spend?: Spend;
    target?: Target;
    lock?: boolean;
  },
) => {
  const { coupon, campaign } = await couponOf(tx, input.code, input.lock);
  const usedHere = await redeemedOn(tx, coupon, input.target);

  if (!usedHere) {
    assertHolder('coupon', coupon, input.holders ?? (input.owner ? [input.owner] : []));
  }

  if (!usedHere && coupon.usageCount >= coupon.usageLimit) {
    throw refuse('Coupon code usage limit reached');
  }

  if (!usedHere && coupon.status === 'done') {
    throw refuse('Coupon code has already been used and is expired');
  }

  if (
    !usedHere &&
    input.owner &&
    coupon.redemptionLimitPerUser !== null &&
    (await usesBy(tx, coupon, input.owner)) >= coupon.redemptionLimitPerUser
  ) {
    throw refuse('Coupon code has already been used and cannot be reused');
  }

  assertSpend('coupon', campaign.restrictions, input.spend);

  if (campaign.status !== 'active') throw refuse('Campaign is not active');

  const now = new Date();

  if (campaign.startDate > now) throw refuse('The campaign has not started yet');

  if ((campaign.finishDateOfUse ?? campaign.endDate) < now) {
    throw refuse('The campaign has ended and the coupon code is expired');
  }

  return { coupon, campaign };
};

/**
 * Redeems the coupon on the target: one use, and the coupon is done once it has no uses left.
 * Redeeming it on the same target again changes nothing. The coupon stays locked until the
 * transaction ends, so two sales never take its last use.
 */
export const redeemCoupon = async (
  tx: Tx,
  input: { code: string; owner: Owner; holders?: NonNullable<Owner>[]; target: Target },
) => {
  const { coupon } = await checkCoupon(tx, { ...input, lock: true });

  if (await redeemedOn(tx, coupon, input.target)) return;

  const values = {
    couponId: coupon.id,
    ownerType: input.owner?.ownerType ?? null,
    ownerId: input.owner?.ownerId ?? null,
    redeemedAt: new Date(),
  };

  await tx
    .insert(couponUses)
    .values({ ...values, ...input.target, orgId: coupon.orgId })
    .onConflictDoUpdate({
      target: [couponUses.orgId, couponUses.targetType, couponUses.targetId],
      set: values,
    });

  await tx
    .update(coupons)
    .set({
      usageCount: sql`${coupons.usageCount} + 1`,
      status: sql`case when ${coupons.usageCount} + 1 >= ${coupons.usageLimit} then 'done' else 'in_use' end`,
    })
    .where(eq(coupons.id, coupon.id));
};

/** What a campaign's or voucher's restrictions say about the products a sale's discount covers. */
type Coverage = Pick<
  CouponRestrictions,
  'productIds' | 'excludeProductIds' | 'categoryIds' | 'excludeCategoryIds'
>;

/** Each product's category and the categories above it, as core's catalog has them. */
export type CategoryPaths = ReadonlyMap<string, string[]>;

const namesCategories = (restrictions: Coverage) =>
  restrictions.categoryIds.length > 0 || restrictions.excludeCategoryIds.length > 0;

/** Whether the restrictions' own product lists let the product in. */
const byProduct = (restrictions: Coverage, id: string) =>
  !restrictions.excludeProductIds.includes(id) &&
  (!restrictions.productIds.length || restrictions.productIds.includes(id));

/**
 * What deciding coverage needs from core for these products, read once for any number of
 * restrictions: each product's category path. Nothing is read unless one of `restrictions` names
 * categories. Call it outside the transaction.
 */
export const categoryPathsOf = async (
  orgId: string,
  productIds: string[],
  restrictions: Coverage[],
): Promise<CategoryPaths> => {
  if (!productIds.length || !restrictions.some(namesCategories)) return new Map();

  const [products, pathOf] = await Promise.all([
    lookupProducts(orgId, productIds),
    categoryTree(orgId),
  ]);

  return new Map(productIds.map((id) => [id, pathOf(products.get(id)?.categoryId ?? null)]));
};

/**
 * The products the restrictions cover: in its products, if it names any, and in its categories or
 * the ones under them, if it names any; never an excluded product or category. Categories come
 * from `paths`, read by `categoryPathsOf` for these products.
 */
export const coverageOf = (restrictions: Coverage, productIds: string[], paths: CategoryPaths) =>
  new Set(
    productIds.filter((id) => {
      if (!byProduct(restrictions, id)) return false;

      if (!namesCategories(restrictions)) return true;

      const path = paths.get(id) ?? [];

      return (
        !path.some((category) => restrictions.excludeCategoryIds.includes(category)) &&
        (!restrictions.categoryIds.length ||
          path.some((category) => restrictions.categoryIds.includes(category)))
      );
    }),
  );

/**
 * The sale's products the restrictions cover (`coverageOf`), reading core's catalog only for the
 * products their own lists let in, and only when they name categories. Call it outside the
 * transaction.
 */
export const coveredProducts = async (
  orgId: string,
  restrictions: Coverage,
  productIds: string[],
) => {
  const candidates = productIds.filter((id) => byProduct(restrictions, id));

  return coverageOf(
    restrictions,
    candidates,
    await categoryPathsOf(orgId, candidates, [restrictions]),
  );
};

/**
 * The percent the coupon takes off each covered line: its value, or for an amount the share of
 * the covered lines' gross it is, so the amount spreads over them by price.
 */
export const couponPercent = (campaign: Pick<Campaign, 'kind' | 'value'>, coveredGross: number) => {
  if (campaign.kind === 'percent') return Math.min(campaign.value, 100);

  return coveredGross > 0 ? Math.min((campaign.value / coveredGross) * 100, 100) : 0;
};

/** What a code gives, as the selling screen shows it. */
export const checkedOf = (coupon: Coupon, campaign: Campaign) => ({
  code: coupon.code,
  title: campaign.title,
  kind: campaign.kind,
  value: campaign.value,
});
