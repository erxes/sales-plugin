import { and, eq, inArray } from 'drizzle-orm';
import { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import { vouchers } from '#/db/schema/vouchers.ts';
import { couponPercent } from '../coupons/check.ts';
import { bonusVouchersFor, type OnSale } from './sales.ts';
import { type Campaign, type Holder, stateOf, type Voucher, type VoucherTarget } from './terms.ts';

// What the buyer's vouchers take off a POS order's lines, as the till's check answers it and as
// a paid order's prices must carry it. A bonus voucher's free units come off first, each whole
// unit once; the picked discount voucher then takes its percent of what is left to pay.

/** A line as the till prices it. */
type Line = { productId: string; quantity: number; unitPrice: number };

/** The free units a bonus voucher gives on the order. */
export const FreeUnits = z.object({
  voucherId: z.string(),
  campaignTitle: z.string(),
  productId: z.string(),
  quantity: z.number(),
});

type FreeUnits = z.infer<typeof FreeUnits>;

/** The picked discount voucher's terms, with the order's products its restrictions cover. */
type Picked = { kind: 'amount' | 'percent'; value: number; covered: Set<string> };

/** A bonus voucher the order can take free units from, and at most how many. */
interface Offer {
  voucher: Voucher;
  campaign: Campaign;
  cap: number;
}

export const TAKES_NOTHING = 'This voucher takes nothing off this order';

/** The order's total before anything comes off, as a voucher's spend limits read it. */
export const grossOf = (lines: Line[]) =>
  lines.reduce((sum, line) => sum + Math.round(line.quantity * line.unitPrice), 0);

/** Who on the order holds vouchers given to them: its buyer. */
export const buyerOf = (order: {
  buyerType?: Holder['ownerType'] | null;
  buyerId?: string | null;
}): Holder[] =>
  order.buyerType && order.buyerId ? [{ ownerType: order.buyerType, ownerId: order.buyerId }] : [];

const productsOf = (lines: Line[]) => [...new Set(lines.map((line) => line.productId))];

/**
 * Locks the holders' open bonus vouchers for the lines' products, in id order: two orders of one
 * buyer wait for each other, and the later one reads what the earlier took.
 */
export const lockBonusVouchers = async (tx: Tx, holders: Holder[], lines: Line[]) => {
  const [holder] = holders;
  const productIds = productsOf(lines);

  if (!holder || !productIds.length) return;

  await tx
    .select({ id: vouchers.id })
    .from(vouchers)
    .where(
      and(
        eq(vouchers.voucherType, 'bonus'),
        eq(vouchers.status, 'new'),
        eq(vouchers.ownerType, holder.ownerType),
        eq(vouchers.ownerId, holder.ownerId),
        inArray(vouchers.bonusProductId, productIds),
      ),
    )
    .orderBy(vouchers.id)
    .for('update');
};

/**
 * The free units each offer allows: what it has left; for one that expired or whose campaign
 * stopped since the order took units, no more than those units, which stay honoured.
 */
export const capped = (offers: Awaited<ReturnType<typeof bonusVouchersFor>>, held: OnSale[]) => {
  const now = new Date();

  return offers.map(({ voucher, campaign, left }): Offer => {
    const open = campaign.status === 'active' && stateOf(voucher, campaign, now) !== 'expired';
    const here = held.find((row) => row.voucher.id === voucher.id && !row.use.redeemedAt);

    return { voucher, campaign, cap: open ? left : Math.min(left, here?.use.quantity ?? 0) };
  });
};

/** The holders' bonus vouchers for the lines' products, soonest to expire first. */
export const offersFor = async (
  tx: Tx,
  holders: Holder[],
  lines: Line[],
  target: VoucherTarget | null,
  held: OnSale[],
) => capped(await bonusVouchersFor(tx, holders, productsOf(lines), target ?? undefined), held);

/** The whole units of the line a voucher can give free: none of a line that costs nothing. */
const wholeUnits = (line: Line) => (line.unitPrice > 0 ? Math.floor(line.quantity) : 0);

/** Each product's units of `units`, one count per line. */
const byProduct = (lines: Line[], units: number[]) => {
  const totals = new Map<string, number>();

  lines.forEach((line, index) => {
    totals.set(line.productId, (totals.get(line.productId) ?? 0) + (units[index] ?? 0));
  });

  return totals;
};

/** The free units the offers give of each product's wanted units: each once, soonest to expire first. */
const freeOf = (wanted: Map<string, number>, offers: Offer[]) => {
  const free: FreeUnits[] = [];

  for (const { voucher, campaign, cap } of offers) {
    const productId = voucher.bonusProductId ?? '';
    const quantity = Math.min(cap, wanted.get(productId) ?? 0);

    if (quantity > 0) {
      wanted.set(productId, (wanted.get(productId) ?? 0) - quantity);
      free.push({ voucherId: voucher.id, campaignTitle: campaign.title, productId, quantity });
    }
  }

  return free;
};

/** The free units the offers give on the lines: each whole unit once, soonest to expire first. */
export const freeUnitsOf = (lines: Line[], offers: Offer[]) =>
  freeOf(byProduct(lines, lines.map(wholeUnits)), offers);

/** Each product's free units, from all the vouchers giving them. */
const totalsOf = (free: FreeUnits[]) => {
  const totals = new Map<string, number>();

  for (const units of free) {
    totals.set(units.productId, (totals.get(units.productId) ?? 0) + units.quantity);
  }

  return totals;
};

/** The free units each line gets: its product's, to its lines in order. */
export const allocated = (lines: Line[], free: FreeUnits[]) => {
  const left = totalsOf(free);

  return lines.map((line) => {
    const units = Math.min(wholeUnits(line), left.get(line.productId) ?? 0);

    left.set(line.productId, (left.get(line.productId) ?? 0) - units);

    return units;
  });
};

/** The bonus vouchers each line's free units come from, soonest to expire first. */
export const regrouped = (lines: Line[], units: number[], offers: Offer[]) =>
  freeOf(byProduct(lines, units), offers);

/** The picked voucher's terms for `takesOf`; null for a voucher without a kind (a bonus one). */
export const pickedTerms = (voucher: Pick<Voucher, 'kind' | 'value'>, covered: Set<string>) =>
  voucher.kind ? { kind: voucher.kind, value: voucher.value, covered } : null;

/** What the vouchers take off the line with `units` free and the picked voucher's percent of the rest. */
const takeOn = (line: Line, units: number, percent: number) => {
  const rest = Math.round(line.quantity * line.unitPrice) - units * line.unitPrice;
  const off = Math.round((rest * percent) / 100);

  return { rest, off, discount: units * line.unitPrice + off };
};

/**
 * What the vouchers take off each line, given its free units (`allocated`): those at its unit
 * price, then the picked voucher's percent of what is left; an amount spreads over the covered
 * lines by what they have left. `taken` is the picked voucher's part.
 */
export const takesOf = (lines: Line[], units: number[], picked: Picked | null) => {
  const covered = lines.map((line) => picked?.covered.has(line.productId) ?? false);

  const coveredRest = lines.reduce(
    (sum, line, index) => sum + (covered[index] ? takeOn(line, units[index] ?? 0, 0).rest : 0),
    0,
  );

  const percent = picked ? couponPercent(picked, coveredRest) : 0;

  const taken = lines.map((line, index) => {
    const freeUnits = units[index] ?? 0;
    const discountPercent = covered[index] ? percent : 0;

    return {
      productId: line.productId,
      freeUnits,
      discountPercent,
      ...takeOn(line, freeUnits, discountPercent),
    };
  });

  return {
    lines: taken.map(({ productId, freeUnits, discountPercent, discount }) => ({
      productId,
      freeUnits,
      discountPercent,
      discount,
    })),
    taken: taken.reduce((sum, row) => sum + row.off, 0),
  };
};

/** A line as a paid push prices it: `discount` is all the till took off it. */
type PaidLine = Line & { name: string; discount: number };

/** A till may round a percent its own way: a line may take off one unit less than the vouchers. */
export const ROUNDING = 1;

/** The most of `most` free units the line's discount gives, with the picked voucher's percent. */
const carriedOn = (line: PaidLine, most: number, percent: number) => {
  let low = 0;
  let high = most;

  // What the vouchers take only grows with each free unit, so the answer is searched in halves.
  while (low < high) {
    const mid = Math.ceil((low + high) / 2);

    if (takeOn(line, mid, percent).discount <= line.discount + ROUNDING) low = mid;
    else high = mid - 1;
  }

  return low;
};

/**
 * The free units a paid order's lines give: of those the order can take, as many as each line's
 * discount carries beside the picked voucher, its product's lines in order. A unit the price
 * doesn't give stays on its voucher, so a voucher is never charged for what the buyer didn't get.
 * An amount voucher's percent moves with the units, so this settles over a few passes.
 */
export const carriedUnits = (lines: PaidLine[], free: FreeUnits[], picked: Picked | null) => {
  const pass = (current: number[], passes: number): number[] => {
    const percents = takesOf(lines, current, picked).lines.map((take) => take.discountPercent);
    const room = totalsOf(free);

    const next = lines.map((line, index) => {
      const most = Math.min(wholeUnits(line), room.get(line.productId) ?? 0);
      const carried = carriedOn(line, most, percents[index] ?? 0);

      room.set(line.productId, (room.get(line.productId) ?? 0) - carried);

      return carried;
    });

    const settled = next.every((count, index) => count === current[index]);

    return settled || passes <= 1 ? next : pass(next, passes - 1);
  };

  return pass(allocated(lines, free), 5);
};
