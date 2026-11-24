import { toMajor, toMinor } from '@/lib/money';
import type { Config, Cover, CoverCount } from '@/lib/types';

/** The notes and coins a cashier counts, in major units, smallest first as the old client listed. */
export const NOTES = [10, 20, 50, 100, 500, 1000, 5000, 10_000, 20_000];

/** What the cashier typed: how many of each note, each other type's total, and their note. */
export interface Counting {
  counts: Record<number, string>;
  counted: Record<string, string>;
  description: string;
}

/** What the cash-up holds, as the form's fields show it. */
export const countingOf = (cover: Cover, currency: string): Counting => ({
  counts: Object.fromEntries(
    (cover.details.find((detail) => detail.paidType === 'cash')?.paidSummary ?? [])
      .filter((note) => note.value)
      .map((note) => [note.kindOfVal, String(note.value)]),
  ),
  counted: Object.fromEntries(
    cover.details
      .filter((detail) => detail.paidType !== 'cash' && detail.counted)
      .map((detail) => [detail.paidType, String(toMajor(detail.counted, currency))]),
  ),
  description: cover.description ?? '',
});

/** The payment types the form counts: cash, the POS's own, and any the cash-up already holds. */
export const typesOf = (config: Config, cover: Cover) => [
  ...new Set([
    'cash',
    ...config.pos.paymentTypes.filter((one) => one.type && !one.walletId).map((one) => one.type),
    ...cover.details.map((detail) => detail.paidType),
  ]),
];

/** What the cashier counted, as the hub takes it: cash by its notes, any other type as a total. */
export const countedDetails = (
  types: string[],
  { counts, counted }: Counting,
  currency: string,
): CoverCount[] =>
  types.map((type) =>
    type === 'cash'
      ? {
          paidType: 'cash',
          paidSummary: NOTES.filter((note) => Number(counts[note]) > 0).map((note) => ({
            kind: 'cash',
            kindOfVal: note,
            value: Number(counts[note]),
            amount: toMinor(note * Number(counts[note]), currency),
          })),
        }
      : { paidType: type, counted: toMinor(Number(counted[type]) || 0, currency) },
  );
