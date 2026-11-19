import { escapeLike } from '@erxes/plugin-sdk/filter';
import { ORPCError } from '@orpc/server';
import { and, desc, eq, ilike, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { audit } from '#/db/core-functions.ts';
import { couponCampaigns, coupons } from '#/db/schema/loyalty.ts';
import { callsCore, reads, writes } from '#/orpc.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { dealFor } from '#/modules/deals/deals.service.ts';
import { columnsOf, CountedCursorPage, CursorPage, found, Id } from '#/modules/shared.ts';
import { checkedOf } from './check.ts';
import { generateCodes } from './codes.ts';
import { dealCouponUse, setDealCoupon } from './deals.ts';
import { CheckedCoupon, Code, CouponFilters, CouponRow } from './schemas.ts';

const view = permission('coupon.view');
const columns = { ...columnsOf(coupons), campaignTitle: couponCampaigns.title };

/** What the coupons' filter bar narrows by: `subject.<column>` as the UI's fields name them. */
const couponFilterFields: ListFields = {
  'subject.campaignId': { expr: coupons.campaignId, type: 'select' },
  'subject.status': { expr: coupons.status, type: 'select' },
  'subject.code': { expr: coupons.code, type: 'text' },
  'subject.usageCount': { expr: coupons.usageCount, type: 'number' },
  'subject.usageLimit': { expr: coupons.usageLimit, type: 'number' },
  'subject.createdAt': { expr: coupons.createdAt, type: 'date' },
};

/** A page of the coupons the filters match, newest first. */
const pageOf = async (
  tx: Tx,
  userId: string,
  { cursor, limit, campaignId, search, filter }: CouponFilters & { cursor?: string; limit: number },
) => {
  const after = cursor
    ? sql`(${coupons.createdAt}, ${coupons.id}) < (select created_at, id from ${coupons} where id = ${cursor})`
    : undefined;

  const where = and(
    campaignId ? eq(coupons.campaignId, campaignId) : undefined,
    search ? ilike(coupons.code, `%${escapeLike(search)}%`) : undefined,
    compileListFilter(couponFilterFields, filter, userId),
  );

  const rows = await tx
    .select(columns)
    .from(coupons)
    .innerJoin(couponCampaigns, eq(couponCampaigns.id, coupons.campaignId))
    .where(and(where, after))
    .orderBy(desc(coupons.createdAt), desc(coupons.id))
    .limit(limit + 1);

  const items = rows.slice(0, limit);

  return {
    items,
    nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
    where,
  };
};

const list = reads(view)
  .input(
    CouponFilters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(100).default(30) }),
  )
  .output(CountedCursorPage(CouponRow))
  .handler(async ({ input, context: { tx, member } }) => {
    const { where, ...page } = await pageOf(tx, member.userId, input);

    const [total] = await tx
      .select({ count: sql<number>`count(*)::int` })
      .from(coupons)
      .where(where);

    return { ...page, totalCount: total?.count ?? 0 };
  });

/** The coupons the filters match, a page at a time, for the UI to write a spreadsheet. */
const exportCoupons = reads(permission('coupon.export'))
  .input(
    CouponFilters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(1000).default(500) }),
  )
  .output(CursorPage(CouponRow))
  .handler(async ({ input, context: { tx, member } }) => {
    const { where: _where, ...page } = await pageOf(tx, member.userId, input);

    return page;
  });

/**
 * Makes the campaign's codes: as many as its code rule says, each with the rule's limits, or
 * its one static code. Codes never repeat within the organisation.
 */
const generate = writes(permission('coupon.manage'))
  .input(z.object({ campaignId: Id }))
  .output(z.object({ created: z.number() }))
  .handler(async ({ input, context: { tx, member } }) => {
    const campaign = found('coupon campaign')(
      await tx.select().from(couponCampaigns).where(eq(couponCampaigns.id, input.campaignId)),
    );

    const rule = campaign.codeRule;

    // One generation at a time, so codes made side by side don't collide.
    await tx.execute(sql`select pg_advisory_xact_lock(hashtextextended('sales.coupon_codes', 0))`);

    const taken = new Set(
      rule.staticCode
        ? []
        : (await tx.select({ code: coupons.code }).from(coupons)).map((row) => row.code),
    );

    const codes = generateCodes(rule, rule.size, taken);

    const created = await tx
      .insert(coupons)
      .values(
        codes.map((code) => ({
          orgId: member.orgId,
          campaignId: campaign.id,
          code,
          usageLimit: rule.usageLimit,
          redemptionLimitPerUser: rule.redemptionLimitPerUser,
        })),
      )
      .onConflictDoNothing()
      .returning({ id: coupons.id });

    if (!created.length) {
      throw new ORPCError('CONFLICT', { message: `The code ${codes.join(', ')} exists already` });
    }

    await audit(tx, member.userId, {
      action: 'coupon.generated',
      targetType: 'coupon_campaign',
      targetId: campaign.id,
      label: campaign.title,
      changes: { created: created.length },
    });

    return { created: created.length };
  });

const DealCoupon = CheckedCoupon.extend({ redeemed: z.boolean() }).nullable();

/** The coupon on the deal, and whether the deal redeemed it when won. */
const ofDeal = reads(permission('deal.view'))
  .input(z.object({ dealId: Id }))
  .output(DealCoupon)
  .handler(async ({ input, context: { tx, member } }) => {
    await dealFor(tx, member, input.dealId);

    const use = await dealCouponUse(tx, input.dealId);

    if (!use) return null;

    const [row] = await tx
      .select({ coupon: coupons, campaign: couponCampaigns })
      .from(coupons)
      .innerJoin(couponCampaigns, eq(couponCampaigns.id, coupons.campaignId))
      .where(eq(coupons.id, use.couponId));

    return row
      ? { ...checkedOf(row.coupon, row.campaign), redeemed: Boolean(use.redeemedAt) }
      : null;
  });

/**
 * Puts a coupon on the deal, checked first so a code the deal can't use never sticks, or takes
 * it off with null. Its discount comes off the deal's lines.
 */
const setOnDeal = callsCore(permission('deal.manage'))
  .input(z.object({ dealId: Id, code: Code.nullable() }))
  .output(CheckedCoupon.nullable())
  .handler(({ input, context: { member } }) => setDealCoupon(member, input.dealId, input.code));

export const couponProcedures = { list, export: exportCoupons, generate, ofDeal, setOnDeal };
