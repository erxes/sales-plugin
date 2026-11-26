import { toMajor, toMinor } from '@/lib/money';
import type { Config, Cover, CoverCount } from '@/lib/types';
import { paymentLabel } from '@/modules/payment/labels';

/** The notes and coins a cashier counts, in major units, smallest first as the old client listed. */
export const NOTES = [10, 20, 50, 100, 500, 1000, 5000, 10_000, 20_000];

/**
 * What the cashier typed, in major units: how many of each note, each other type's total, and
 * their note.
 */
export interface Counting {
  counts: Record<number, number>;
  counted: Record<string, number>;
  description: string;
}

/** What the cash-up holds, as the form's fields show it. */
export const countingOf = (cover: Cover, currency: string): Counting => ({
  counts: Object.fromEntries(
    (cover.details.find((detail) => detail.paidType === 'cash')?.paidSummary ?? [])
      .filter((note) => note.value)
      .map((note) => [note.kindOfVal, note.value]),
  ),
  counted: Object.fromEntries(
    cover.details
      .filter((detail) => detail.paidType !== 'cash' && detail.counted)
      .map((detail) => [detail.paidType, toMajor(detail.counted, currency)]),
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

/** What the notes counted add up to, in major units. */
export const cashTotal = (counts: Counting['counts']) =>
  NOTES.reduce((sum, note) => sum + note * (counts[note] ?? 0), 0);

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
          paidSummary: NOTES.filter((note) => (counts[note] ?? 0) > 0).map((note) => ({
            kind: 'cash',
            kindOfVal: note,
            value: counts[note] ?? 0,
            amount: toMinor(note * (counts[note] ?? 0), currency),
          })),
        }
      : { paidType: type, counted: toMinor(counted[type] ?? 0, currency) },
  );

/** One payment type against what was sold by it, in major units. */
export interface PaymentRow {
  type: string;
  title: string;
  system: number;
  counted: number;
}

/** Each type the form counts: what its sales came to (the hub's) and what the cashier counted. */
export const paymentRows = (
  config: Config,
  cover: Cover,
  counting: Counting,
  currency: string,
): PaymentRow[] =>
  typesOf(config, cover).map((type) => ({
    type,
    title: paymentLabel(config, type),
    system: toMajor(cover.details.find((one) => one.paidType === type)?.expected ?? 0, currency),
    counted: type === 'cash' ? cashTotal(counting.counts) : (counting.counted[type] ?? 0),
  }));
