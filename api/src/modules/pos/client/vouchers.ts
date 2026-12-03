import { and, eq } from 'drizzle-orm';
import { type Tx, withOrg } from '#/db/client.ts';
import { posOrders } from '#/db/schema/pos.ts';
import { coveredProducts } from '#/modules/loyalty/coupons/check.ts';
import { refuse, voucherOf } from '#/modules/loyalty/vouchers/lifecycle.ts';
import { takesVouchers } from '#/modules/loyalty/vouchers/pos.ts';
import {
  allocated,
  buyerOf,
  carriedUnits,
  freeUnitsOf,
  grossOf,
  lockBonusVouchers,
  offersFor,
  pickedTerms,
  regrouped,
  ROUNDING,
  TAKES_NOTHING,
  takesOf,
} from '#/modules/loyalty/vouchers/posLines.ts';
import { holdBonus, holdVoucher, releaseVoucher } from '#/modules/loyalty/vouchers/sales.ts';
import { inSequence } from '#/modules/shared.ts';
import {
  redeemTarget,
  releaseTarget,
  returnTarget,
  vouchersOn,
} from '#/modules/loyalty/vouchers/settle.ts';
import type { Holder, Voucher, VoucherTarget } from '#/modules/loyalty/vouchers/terms.ts';
import type { PosRef } from './config.ts';
import type { ClientOrder } from './schemas.ts';

// What a pushed order does to its buyer's vouchers, in the order's transaction. Open, it holds the
// discount voucher it was pushed with and the free units its lines get from the buyer's bonus
// vouchers, worked out here; pushed paid, it uses the picked voucher, which its lines must carry,
// and the free units its prices give. A return gives them back; an order cancelled, or returned
// before it was paid here, lets them go.

const targetOf = (orderId: string): VoucherTarget => ({
  targetType: 'pos_order',
  targetId: orderId,
});

/** Who the voucher history names: the cashier, else the POS. */
const actorOf = (ref: PosRef, userId: string | null | undefined) => ({
  userId: userId ?? `pos:${ref.posId}`,
});

/**
 * The products the voucher a paid push picks covers, for checking the order's prices. Read before
 * the order's transaction, since core may be asked; null when there is nothing to check: no
 * voucher, not paid, or paid here already.
 */
export const pickedCoverage = async (ref: PosRef, order: ClientOrder) => {
  const { voucherId } = order;

  if (!voucherId || !order.paidAt || order.status === 'return') return null;

  const restrictions = await withOrg(ref.orgId, async (tx) => {
    const [stored] = await tx
      .select({ paidAt: posOrders.paidAt })
      .from(posOrders)
      .where(and(eq(posOrders.posId, ref.posId), eq(posOrders.clientId, order.id)));

    // A voucher's terms never change once given, so they are read here, outside the push.
    return stored?.paidAt ? null : (await voucherOf(tx, voucherId)).voucher.restrictions;
  });

  return restrictions
    ? coveredProducts(
        ref.orgId,
        restrictions,
        order.lines.map((line) => line.productId),
      )
    : null;
};

const isHolder = (voucher: Voucher, holders: Holder[]) =>
  holders.some(
    (holder) => holder.ownerType === voucher.ownerType && holder.ownerId === voucher.ownerId,
  );

/** A line as the push priced it. */
type PricedLine = Parameters<typeof grossOf>[0][number] & { name: string; discount: number };

/** The push, as the order's vouchers see it. */
export interface Pushed {
  order: ClientOrder;
  /** The order's id here. */
  orderId: string;
  /** Paid here before this push. */
  wasPaid: boolean;
  lines: PricedLine[];
  /** The organisation's currency, which the lines are in. */
  currency: string;
  /** `pickedCoverage`. */
  covered: Set<string> | null;
}

/**
 * Holds the pushed discount voucher for the order, letting go of any other it held (an order has
 * one), and sets the free units the buyer's bonus vouchers give on its lines: all it can take
 * while open; once paid, those its prices give. Returns each line's free units.
 */
const holdOrderVouchers = async (tx: Tx, ref: PosRef, pushed: Pushed, target: VoucherTarget) => {
  const { order, lines } = pushed;
  const by = actorOf(ref, order.userId);
  const holders = buyerOf(order);
  const accepts = await takesVouchers(tx, ref.posId);

  if (order.voucherId && !accepts) throw refuse('This POS does not take vouchers');

  const open = (await vouchersOn(tx, target)).filter(({ use }) => !use.redeemedAt);

  // One it holds that is no longer the buyer's goes too, and the pick is checked afresh.
  const dropped = open.filter(
    ({ voucher }) =>
      voucher.voucherType === 'discount' &&
      !(voucher.id === order.voucherId && isHolder(voucher, holders)),
  );

  // One step at a time: each locks its voucher.
  await inSequence(dropped, ({ voucher }) =>
    releaseVoucher(tx, { voucherId: voucher.id, target, by }),
  );

  const picked = order.voucherId
    ? await holdVoucher(tx, {
        voucherId: order.voucherId,
        holders,
        target,
        spend: { totalAmount: grossOf(lines), currency: pushed.currency },
        by,
      })
    : null;

  const terms = picked && pickedTerms(picked.voucher, pushed.covered ?? new Set());

  if (accepts) await lockBonusVouchers(tx, holders, lines);

  const offers = accepts ? await offersFor(tx, holders, lines, target, open) : [];
  const entitled = freeUnitsOf(lines, offers);
  const units = order.paidAt ? carriedUnits(lines, entitled, terms) : allocated(lines, entitled);
  const free = regrouped(lines, units, offers);
  const given = new Set(free.map((each) => each.voucherId));

  const ended = open.filter(
    ({ voucher }) => voucher.voucherType === 'bonus' && !given.has(voucher.id),
  );

  const steps = [...ended.map(({ voucher }) => ({ voucherId: voucher.id, quantity: 0 })), ...free];

  await inSequence(steps, ({ voucherId, quantity }) =>
    holdBonus(tx, { voucherId, holders, target, quantity, by }),
  );

  return { picked, terms, units };
};

/** Refuses paid lines that take off less than the order's vouchers do: the prices carry them. */
const assertCarried = (lines: PricedLine[], takes: ReturnType<typeof takesOf>, picked: boolean) => {
  if (picked && !takes.taken) throw refuse(TAKES_NOTHING);

  const short = lines.findIndex(
    (line, index) => line.discount + ROUNDING < (takes.lines[index]?.discount ?? 0),
  );

  const line = lines[short];

  if (line) {
    throw refuse(
      `The vouchers take ${String(takes.lines[short]?.discount)} off ${line.name}, but the line takes ${String(line.discount)}: check them again`,
    );
  }
};

/**
 * What the push does to the order's vouchers. Paid here before, a return gives back what it used
 * and any other push changes nothing. Open here, it holds what it was pushed with; pushed paid,
 * its lines must carry the picked voucher, and it uses that and the free units they give.
 * Returned before it was paid here, nothing was used: it lets them go.
 */
export const syncOrderVouchers = async (tx: Tx, ref: PosRef, pushed: Pushed) => {
  const target = targetOf(pushed.orderId);
  const by = actorOf(ref, pushed.order.userId);
  const returned = pushed.order.status === 'return';

  if (pushed.wasPaid) {
    if (returned) await returnTarget(tx, target, by);

    return;
  }

  if (returned) {
    await releaseTarget(tx, target, by);

    return;
  }

  const { picked, terms, units } = await holdOrderVouchers(tx, ref, pushed, target);

  if (!pushed.order.paidAt) return;

  assertCarried(pushed.lines, takesOf(pushed.lines, units, terms), Boolean(picked));
  await redeemTarget(tx, target, by);
};

/** An order cancelled before it was paid lets go of what it held. */
export const releaseOrderVouchers = (
  tx: Tx,
  ref: PosRef,
  orderId: string,
  userId: string | null | undefined,
) => releaseTarget(tx, targetOf(orderId), actorOf(ref, userId));

/** The discount voucher the order holds or used; null without one. */
export const pickedVoucherOf = async (tx: Tx, orderId: string) => {
  const uses = await vouchersOn(tx, targetOf(orderId));

  return uses.find(({ voucher }) => voucher.voucherType === 'discount')?.voucher.id ?? null;
};
