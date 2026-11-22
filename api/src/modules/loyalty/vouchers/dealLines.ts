import { eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines } from '#/db/schema/deals.ts';
import {
  amountBeforeOffers,
  lineAmounts,
  type linesOf,
  refreshTotals,
} from '#/modules/deals/lines.service.ts';
import { inSequence } from '#/modules/shared.ts';
import { couponPercent } from '../coupons/check.ts';
import type { Voucher } from './terms.ts';

// What a deal's vouchers take off its lines, as the till works it out (`posLines.ts`). A bonus
// voucher's free units come off first, a whole unit at the line's price each; the discount
// voucher then takes its percent of what each line it covers has left to pay, or spreads its
// amount over them by what they have left, so a unit given free is never discounted again. A
// line keeps both in `voucherDiscount`, apart from the member's own discount, the plans' and the
// coupon's, which still counts the full price.

export type Line = Awaited<ReturnType<typeof linesOf>>[number];

const grossOf = (line: Line) => Math.round(line.quantity * line.unitPrice);

/** A line a voucher can take something off: used, of a product, and not a plan's free one. */
const sells = (line: Line): line is Line & { productId: string } =>
  line.used && !line.bonus && line.productId !== null;

/** The products the deal's lines sell, each once. */
export const productsSold = (lines: Line[]) => [
  ...new Set(lines.filter(sells).map((line) => line.productId)),
];

/**
 * Every product on the deal's lines, ticked or not, each once: what a discount voucher's
 * restrictions are read against, so a line ticked later is covered as it was priced.
 */
export const productsOn = (lines: Line[]) => [
  ...new Set(lines.flatMap((line) => (line.productId ? [line.productId] : []))),
];

/** A discount voucher that takes nothing off the deal is never picked, so never used for nothing. */
export const NOTHING_OFF = 'This voucher takes nothing off this deal';

/** One held that came to take nothing stays on the deal, but the deal isn't won with it. */
export const HELD_FOR_NOTHING =
  'This voucher takes nothing off the deal: take it off or add what it covers';

/** The sale's total before the coupon and vouchers: its used lines in the deal's currency. */
export const totalBeforeOffers = (lines: Line[], currency: string) =>
  lines
    .filter((line) => line.used && line.currency === currency)
    .reduce((sum, line) => sum + amountBeforeOffers(line), 0);

/** Free units by line id, as `spreadUnits` gives them. */
export type FreeUnits = ReadonlyMap<string, number>;

/** What the line has left to pay after its free units. */
const restOf = (line: Line, free: FreeUnits) =>
  grossOf(line) - (free.get(line.id) ?? 0) * line.unitPrice;

/**
 * What the discount voucher takes off each line it covers, the products in `covered` sold in the
 * deal's currency: its percent of what the line has left after its free units, or its amount
 * spread over them by what they have left.
 */
export const discountParts = (
  lines: Line[],
  currency: string,
  voucher: Pick<Voucher, 'kind' | 'value'> | null,
  covered: Set<string>,
  free: FreeUnits,
) => {
  const kind = voucher?.kind;

  if (!voucher || !kind) return new Map<string, number>();

  const covers = lines.filter(
    (line) => sells(line) && line.currency === currency && covered.has(line.productId),
  );

  const percent = couponPercent(
    { kind, value: voucher.value },
    covers.reduce((sum, line) => sum + restOf(line, free), 0),
  );

  return new Map(covers.map((line) => [line.id, Math.round((restOf(line, free) * percent) / 100)]));
};

/** What the free units take off each line: each at the line's unit price. */
export const freeParts = (lines: Line[], free: FreeUnits) =>
  new Map(lines.map((line) => [line.id, (free.get(line.id) ?? 0) * line.unitPrice]));

/** Free units of `productId` a bonus voucher may give the sale: at most `units`. */
export interface BonusOffer {
  voucherId: string;
  productId: string;
  units: number;
}

/**
 * Spreads each bonus voucher's free units over the lines of its product, vouchers and lines in
 * their order, never more whole units than a line sells, and none on a line that costs nothing.
 * The units each voucher gives, and each line's free units.
 */
export const spreadUnits = (lines: Line[], offers: BonusOffer[]) => {
  const room = new Map(
    lines
      .filter((line) => sells(line) && line.unitPrice > 0)
      .map((line) => [line.id, Math.floor(line.quantity)]),
  );

  const units = new Map<string, number>();
  const free = new Map<string, number>();

  for (const offer of offers) {
    let wanted = offer.units;

    for (const line of lines) {
      const given =
        line.productId === offer.productId ? Math.min(wanted, room.get(line.id) ?? 0) : 0;

      if (given > 0) {
        room.set(line.id, (room.get(line.id) ?? 0) - given);
        free.set(line.id, (free.get(line.id) ?? 0) + given);
        units.set(offer.voucherId, (units.get(offer.voucherId) ?? 0) + given);
        wanted -= given;
      }
    }
  }

  return { units, free };
};

/** What `parts` take off the deal in all. */
export const takenBy = (parts: Map<string, number>) =>
  [...parts.values()].reduce((sum, value) => sum + value, 0);

/** Each line's discount voucher part and bonus part added up, by line id. */
export const addParts = (...parts: Map<string, number>[]) => {
  const sum = new Map<string, number>();

  for (const part of parts) {
    for (const [lineId, value] of part) sum.set(lineId, (sum.get(lineId) ?? 0) + value);
  }

  return sum;
};

/**
 * Writes what the vouchers take off each line, `parts` by line id and nothing off the others,
 * then the deal's totals if any line changed.
 */
export const writeVoucherLines = async (
  tx: Tx,
  dealId: string,
  lines: Line[],
  parts: Map<string, number>,
) => {
  const changed = lines.filter((line) => (parts.get(line.id) ?? 0) !== line.voucherDiscount);

  await inSequence(changed, (line) => {
    const voucherDiscount = parts.get(line.id) ?? 0;

    return tx
      .update(dealLines)
      .set({ voucherDiscount, ...lineAmounts({ ...line, voucherDiscount }) })
      .where(eq(dealLines.id, line.id));
  });

  if (changed.length) await refreshTotals(tx, dealId);
};
