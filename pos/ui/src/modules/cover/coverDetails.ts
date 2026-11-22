import { toMinor } from '@/lib/money';
import type { CoverDetail } from '@/lib/types';

/** The notes and coins a cashier counts, in major units. */
export const NOTES = [20_000, 10_000, 5_000, 1_000, 500, 100, 50, 20, 10];

/** The cash the notes add up to, in minor units. */
export const cashOf = (counts: Record<number, string>, currency: string) =>
  toMinor(
    NOTES.reduce((sum, note) => sum + note * (Number(counts[note]) || 0), 0),
    currency,
  );

/** The cash-up's details: cash by notes, every other type by what was typed in. */
export const coverDetails = ({
  types,
  expected,
  counts,
  counted,
  currency,
}: {
  types: string[];
  expected: Map<string, number>;
  counts: Record<number, string>;
  counted: Record<string, string>;
  currency: string;
}): CoverDetail[] =>
  types.map((type) =>
    type === 'cash'
      ? {
          paidType: 'cash',
          expected: expected.get('cash') ?? 0,
          counted: cashOf(counts, currency),
          paidSummary: NOTES.filter((note) => Number(counts[note])).map((note) => ({
            kind: 'cash',
            kindOfVal: note,
            value: Number(counts[note]),
            amount: toMinor(note * Number(counts[note]), currency),
          })),
        }
      : {
          paidType: type,
          expected: expected.get(type) ?? 0,
          counted: toMinor(Number(counted[type]) || 0, currency),
          paidSummary: [],
        },
  );
