import { isDeepStrictEqual } from 'node:util';
import type { EbarimtLineTaxInfo } from '@erxes/core-contract';
import type { dealLines } from '#/db/schema/deals.ts';
import type { ReceiptGroup } from './tax.ts';

/**
 * A sold line, in the smallest unit: `amount` is what the buyer pays for it. A deal's line or a
 * POS order's, which keep these columns alike, with its exception to the sale's eBarimt
 * `taxInfo` (null: taxed as the sale).
 */
export type SaleLine = Pick<
  typeof dealLines.$inferSelect,
  'id' | 'productId' | 'name' | 'quantity' | 'unitPrice' | 'discount' | 'amount'
> & { taxInfo: EbarimtLineTaxInfo | null };

const EPSILON = 1e-9;

/** Takes `quantity` of a line: the part's amount and discount, rounded to the smallest unit. */
const part = (line: SaleLine, quantity: number) => {
  const share = quantity / line.quantity;

  return { amount: Math.round(line.amount * share), discount: Math.round(line.discount * share) };
};

interface Entry {
  line: SaleLine;
  /** What the line sold with a group's sub product, as one line each time. */
  pairs: SaleLine[];
}

/**
 * The group's first main and sub line still holding some and taxed alike, put together as one
 * line on the main line's place; null when there is none. A pair is taxed as its main line, so a
 * sub product taxed otherwise (VAT-free, left off) stays on its own line.
 */
const pairOnce = (rest: Entry[], group: ReceiptGroup) => {
  const holding = (productId: string) =>
    rest.filter(({ line }) => line.productId === productId && line.quantity > EPSILON);

  const subs = holding(group.subProductId);
  let main: Entry | undefined;
  let sub: Entry | undefined;

  for (const each of holding(group.mainProductId)) {
    main = each;
    sub = subs.find(({ line }) => isDeepStrictEqual(line.taxInfo, each.line.taxInfo));

    if (sub) break;
  }

  if (!main || !sub) return null;

  const quantity = Math.min(main.line.quantity, sub.line.quantity);
  const mainPart = part(main.line, quantity);
  const subPart = part(sub.line, quantity);

  main.pairs.push({
    ...main.line,
    id: `${main.line.id}@${sub.line.id}`,
    quantity,
    unitPrice: main.line.unitPrice + sub.line.unitPrice,
    amount: mainPart.amount + subPart.amount,
    discount: mainPart.discount + subPart.discount,
  });

  const taken = new Map([
    [main, mainPart],
    [sub, subPart],
  ]);

  return rest.map((entry) => {
    const used = taken.get(entry);

    if (!used) return entry;

    return {
      ...entry,
      line: {
        ...entry.line,
        quantity: entry.line.quantity - quantity,
        amount: entry.line.amount - used.amount,
        discount: entry.line.discount - used.discount,
      },
    };
  });
};

/**
 * Sells a main product and its sub product as one line, as core's product groups say and as
 * core's own receipts do: in the groups' order, as many of the pair as both lines hold, until
 * either product has no line left taxed alike. What is left of either stays on its own line.
 */
export const combineGroups = (lines: SaleLine[], groups: ReceiptGroup[]) => {
  let rest: Entry[] = lines.map((line) => ({ line, pairs: [] }));

  for (const group of groups) {
    for (let next = pairOnce(rest, group); next; next = pairOnce(rest, group)) rest = next;
  }

  return rest.flatMap(({ line, pairs }) => [...pairs, ...(line.quantity > EPSILON ? [line] : [])]);
};
