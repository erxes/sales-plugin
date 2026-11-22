import { ORPCError } from '@orpc/server';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { type Tx, withOrg } from '#/db/client.ts';
import { BUYER_TYPES, pos, posOrders } from '#/db/schema/pos.ts';
import { voucherCampaigns, vouchers } from '#/db/schema/vouchers.ts';
import type { PosRef } from '#/modules/pos/client/config.ts';
import { Id, mapInSequence } from '#/modules/shared.ts';
import { assertHolder, categoryPathsOf, coverageOf, coveredProducts } from '../coupons/check.ts';
import { PosCouponCheck } from '../coupons/pos.ts';
import { refuse, voucherOf } from './lifecycle.ts';
import {
  allocated,
  buyerOf,
  capped,
  FreeUnits,
  freeUnitsOf,
  grossOf,
  offersFor,
  pickedTerms,
  TAKES_NOTHING,
  takesOf,
} from './posLines.ts';
import { rowOf } from './queries.ts';
import { bonusVouchersFor, checkVoucher } from './sales.ts';
import { VoucherRow } from './schemas.ts';
import { vouchersOn } from './settle.ts';
import { expiresAtSql, type Holder, voucherColumns, type VoucherTarget } from './terms.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';

// The buyer's vouchers at the till: which discount voucher the order can pick, and what the
// picked one and the buyer's bonus vouchers take off its lines (`posLines.ts`). The till asks
// here, then pushes the order with the voucher it picked (`pos/client/vouchers.ts`).

const When = z.coerce.date();

/** A voucher as the till reads it: its dates arrive as ISO strings. */
const TillVoucher = VoucherRow.extend({
  endsAt: When.nullable(),
  usedAt: When.nullable(),
  cancelledAt: When.nullable(),
  createdAt: When,
  updatedAt: When,
  expiresAt: When.nullable(),
});

/** The order the till asks about: its buyer, its lines and, once pushed, its id. */
export const PosVoucherQuery = z.object({
  buyerType: z.enum(BUYER_TYPES).nullish(),
  buyerId: Id.nullish(),
  /** The client's id for the order, once pushed: the vouchers it holds count as its own. */
  orderId: Id.nullish(),
  lines: PosCouponCheck.shape.lines,
});

export const PosVoucherCheck = PosVoucherQuery.extend({
  /** The discount voucher the cashier picked; none: only the buyer's bonus vouchers. */
  voucherId: Id.nullish(),
});

/** `POST /pos-client/vouchers/buyer`: the buyer's open vouchers, as this order can take them. */
export const PosBuyerVouchers = z.object({
  /** Discount vouchers, soonest to expire first: whether this order can pick each, and why not. */
  discounts: z.array(TillVoucher.extend({ pickable: z.boolean(), reason: z.string().nullable() })),
  /** Bonus vouchers with the free units this order can still take. */
  bonuses: z.array(TillVoucher.extend({ left: z.number() })),
});

/** `POST /pos-client/vouchers/check`: what the vouchers take off the order. */
export const PosVoucherTakes = z.object({
  /** The picked discount voucher; null when none was sent. */
  voucher: TillVoucher.nullable(),
  /** Each line, in the order sent. */
  lines: z.array(
    z.object({
      productId: z.string(),
      /** Units of it the bonus vouchers give free. */
      freeUnits: z.number(),
      /** The picked voucher's percent off what the line has left to pay after its free units. */
      discountPercent: z.number(),
      /** What the vouchers take off the line in all, in the smallest unit. */
      discount: z.number(),
    }),
  ),
  bonuses: z.array(FreeUnits),
});

/** Whether the POS's settings take vouchers. */
export const takesVouchers = async (tx: Tx, posId: string) => {
  const [till] = await tx
    .select({ acceptVouchers: pos.acceptVouchers })
    .from(pos)
    .where(eq(pos.id, posId));

  return Boolean(till?.acceptVouchers);
};

const assertTakesVouchers = async (tx: Tx, posId: string) => {
  if (!(await takesVouchers(tx, posId))) throw refuse('This POS does not take vouchers');
};

/** The POS's pushed order with this client id, as the sale its vouchers are on; null before. */
const orderTarget = async (tx: Tx, posId: string, clientId: string | null | undefined) => {
  if (!clientId) return null;

  const [order] = await tx
    .select({ id: posOrders.id })
    .from(posOrders)
    .where(and(eq(posOrders.posId, posId), eq(posOrders.clientId, clientId)));

  return order ? ({ targetType: 'pos_order', targetId: order.id } satisfies VoucherTarget) : null;
};

/**
 * What the picked discount voucher and the buyer's bonus vouchers take off the order's lines.
 * Refuses a voucher the order can't use, or one that takes nothing off it, and a POS that takes
 * no vouchers. One the order already holds passes, as it was picked.
 */
export const checkPosVouchers = async (
  ref: PosRef,
  input: z.infer<typeof PosVoucherCheck>,
): Promise<z.input<typeof PosVoucherTakes>> => {
  const { voucherId, lines } = input;
  const holders = buyerOf(input);

  const { target, restrictions } = await withOrg(ref.orgId, async (tx) => {
    await assertTakesVouchers(tx, ref.posId);

    return {
      target: await orderTarget(tx, ref.posId, input.orderId),
      restrictions: voucherId ? (await voucherOf(tx, voucherId)).voucher.restrictions : null,
    };
  });

  // Its terms never change, so what it covers is read from core between the two transactions.
  const covered = restrictions
    ? await coveredProducts(
        ref.orgId,
        restrictions,
        lines.map((line) => line.productId),
      )
    : new Set<string>();

  const currency = await orgCurrency(ref.orgId);

  const { picked, offers, row } = await withOrg(ref.orgId, async (tx) => {
    const held = target ? await vouchersOn(tx, target) : [];

    const checked = voucherId
      ? await checkVoucher(tx, {
          voucherId,
          holders,
          target: target ?? undefined,
          spend: { totalAmount: grossOf(lines), currency },
        })
      : null;

    return {
      picked: checked,
      offers: await offersFor(tx, holders, lines, target, held),
      row: voucherId ? await rowOf(tx, voucherId) : null,
    };
  });

  // One the order holds passes as it was picked, but only for the buyer it was picked for.
  if (picked) assertHolder('voucher', picked.voucher, holders);

  const free = freeUnitsOf(lines, offers);

  const takes = takesOf(
    lines,
    allocated(lines, free),
    picked && pickedTerms(picked.voucher, covered),
  );

  if (picked && !takes.taken) throw refuse(TAKES_NOTHING);

  return { voucher: row, lines: takes.lines, bonuses: free };
};

/** Why `check` refuses, or null when it passes; anything but a refusal goes on up. */
const refusalOf = async (check: () => Promise<unknown>) => {
  try {
    await check();

    return null;
  } catch (error) {
    if (error instanceof ORPCError && error.status < 500) return error.message;

    throw error;
  }
};

/** The holder's new and held vouchers, soonest to expire first. */
const openVouchersOf = async (tx: Tx, holders: Holder[]) => {
  const [holder] = holders;

  if (!holder) return [];

  return tx
    .select(voucherColumns)
    .from(vouchers)
    .innerJoin(voucherCampaigns, eq(voucherCampaigns.id, vouchers.campaignId))
    .where(
      and(
        eq(vouchers.ownerType, holder.ownerType),
        eq(vouchers.ownerId, holder.ownerId),
        inArray(vouchers.status, ['new', 'held']),
      ),
    )
    .orderBy(sql`${expiresAtSql} asc nulls last`, vouchers.createdAt, vouchers.id);
};

/**
 * The buyer's open vouchers for the till: each discount one with whether this order can pick it
 * and why not, by the check a pick runs; each bonus one with the free units the order can take.
 * An expired voucher is left out, unless this order took it while it worked.
 */
export const buyerVouchers = async (
  ref: PosRef,
  input: z.infer<typeof PosVoucherQuery>,
): Promise<z.input<typeof PosBuyerVouchers>> => {
  const { lines } = input;
  const holders = buyerOf(input);
  const currency = await orgCurrency(ref.orgId);

  const found = await withOrg(ref.orgId, async (tx) => {
    await assertTakesVouchers(tx, ref.posId);

    const target = await orderTarget(tx, ref.posId, input.orderId);
    const held = target ? await vouchersOn(tx, target) : [];
    const own = new Set(held.map((row) => row.voucher.id));
    const rows = await openVouchersOf(tx, holders);

    const discounts = rows.filter(
      (row) => row.voucherType === 'discount' && (row.state !== 'expired' || own.has(row.id)),
    );

    const bonusProducts = rows.flatMap((row) =>
      row.voucherType === 'bonus' && row.bonusProductId ? [row.bonusProductId] : [],
    );

    // The check a pick runs, one voucher at a time.
    const refusals = await mapInSequence(discounts, (row) =>
      refusalOf(() =>
        checkVoucher(tx, {
          voucherId: row.id,
          holders,
          target: target ?? undefined,
          spend: { totalAmount: grossOf(lines), currency },
        }),
      ),
    );

    return {
      rows,
      discounts,
      refusals,
      bonuses: capped(
        await bonusVouchersFor(tx, holders, [...new Set(bonusProducts)], target ?? undefined),
        held,
      ),
    };
  });

  const units = allocated(lines, freeUnitsOf(lines, found.bonuses));
  const productIds = lines.map((line) => line.productId);

  // What the pickable ones cover: core's catalog read once for all of them, outside the
  // transaction.
  const paths = await categoryPathsOf(
    ref.orgId,
    productIds,
    found.discounts.filter((_, index) => !found.refusals[index]).map((row) => row.restrictions),
  );

  const takes = (row: (typeof found.discounts)[number]) =>
    takesOf(lines, units, pickedTerms(row, coverageOf(row.restrictions, productIds, paths))).taken;

  const reasons = found.discounts.map(
    (row, index) => found.refusals[index] ?? (takes(row) ? null : TAKES_NOTHING),
  );

  const byId = new Map(found.rows.map((row) => [row.id, row]));

  return {
    discounts: found.discounts.map((row, index) => {
      const reason = reasons[index] ?? null;

      return { ...row, pickable: reason === null, reason };
    }),
    bonuses: found.bonuses.flatMap(({ voucher, cap }) => {
      const row = byId.get(voucher.id);

      return row && cap > 0 ? [{ ...row, left: cap }] : [];
    }),
  };
};
