import { fromAmountInput, toAmountInput } from 'erxes-ui';
import type { DealDetail, PaymentType } from '~/lib/types.ts';

/** Cash: every deal takes it, under the pipeline's title for it if it names one. */
const CASH = 'cash';

/** The ways to pay, as the pay area offers them: cash first, then the pipeline's types. */
export const payTypesOf = (types: PaymentType[], cashTitle: string): PaymentType[] => [
  types.find((payment) => payment.type === CASH) ?? { type: CASH, title: cashTitle },
  ...types.filter((payment) => payment.type !== CASH),
];

/** The pipeline's types core's invoices pay; a member never types them. */
export const onlineOf = (types: PaymentType[]) =>
  new Set(types.filter((payment) => payment.online).map((payment) => payment.type));

/** A payment being typed: its type, its currency and the amount as typed. */
export interface PayRow {
  /** Names the row while it is typed, as types and currencies may change. */
  key: string;
  type: string;
  currency: string;
  text: string;
}

/** A new row, filled in later. */
const newRow = (type: string, currency: string): PayRow => ({
  key: crypto.randomUUID(),
  type,
  currency,
  text: '',
});

/** The amount a row pays, in its currency's smallest unit; 0 while it is not a number. */
export const amountOf = (row: Pick<PayRow, 'currency' | 'text'>) => {
  const typed = row.text.trim().replaceAll(',', '');
  const amount = typed === '' ? 0 : fromAmountInput(typed, row.currency);

  return Number.isFinite(amount) && amount > 0 ? amount : 0;
};

/** The deal's saved payments as rows, apart from what its invoices paid. */
export const rowsOf = (deal: DealDetail, online: Set<string>): PayRow[] => [
  ...Object.entries(deal.payments)
    .filter(([type, amount]) => amount > 0 && !online.has(type))
    .map(([type, amount]) => ({
      key: `${type}:${deal.currency}`,
      type,
      currency: deal.currency,
      text: toAmountInput(amount, deal.currency),
    })),
  ...deal.foreignPayments.map(({ type, currency, amount }) => ({
    key: `${type}:${currency}`,
    type,
    currency,
    text: toAmountInput(amount, currency),
  })),
];

const add = (sums: Map<string, number>, currency: string, amount: number) =>
  sums.set(currency, (sums.get(currency) ?? 0) + amount);

/** What the used lines come to, by currency; the deal's own currency first. */
export const totalsOf = (deal: DealDetail) => {
  const sums = new Map<string, number>([[deal.currency, 0]]);

  for (const line of deal.lines) if (line.used) add(sums, line.currency, line.amount);

  return sums;
};

/** What is paid by currency: the rows, and what the deal's invoices paid. */
export const paidOf = (deal: DealDetail, online: Set<string>, rows: PayRow[]) => {
  const sums = new Map<string, number>([[deal.currency, 0]]);

  for (const [type, amount] of Object.entries(deal.payments)) {
    if (online.has(type)) add(sums, deal.currency, amount);
  }

  for (const row of rows) add(sums, row.currency, amountOf(row));

  return sums;
};

/** What the deal has saved as paid, by currency. */
export const savedPaidOf = (deal: DealDetail) => {
  const sums = new Map<string, number>([[deal.currency, 0]]);

  for (const amount of Object.values(deal.payments)) add(sums, deal.currency, amount);

  for (const payment of deal.foreignPayments) add(sums, payment.currency, payment.amount);

  return sums;
};

/** Total less paid, by currency, for every currency either has; above 0 is still owed. */
export const balanceOf = (totals: Map<string, number>, paid: Map<string, number>) => {
  const balance = new Map<string, number>();

  for (const [currency, amount] of totals) add(balance, currency, amount);

  for (const [currency, amount] of paid) add(balance, currency, -amount);

  return balance;
};

/**
 * The row paying what is left in its currency (at most `max`, a points limit), with the other
 * rows' amounts as they are.
 */
const fillRest = (
  rows: PayRow[],
  index: number,
  left: (currency: string) => number,
  max?: number,
) => {
  const row = rows[index];

  if (!row) return rows;

  const rest = left(row.currency) + amountOf(row);
  const amount = Math.max(0, Math.min(rest, max ?? rest));

  return rows.with(index, { ...row, text: amount ? toAmountInput(amount, row.currency) : '' });
};

/**
 * A card pressed: its type's row paying what is left in `currency` (at most `max`), or, when the
 * type has a row, the rows without it.
 */
export const toggleRow = (
  rows: PayRow[],
  type: string,
  currency: string,
  leftBy: (rows: PayRow[]) => (currency: string) => number,
  max?: number,
) => {
  if (rows.some((row) => row.type === type)) return rows.filter((row) => row.type !== type);

  const added = rows.concat(newRow(type, currency));

  return fillRest(added, added.length - 1, leftBy(added), max);
};

/**
 * Pays what is left in each currency: on the last row in that currency whose type `skip` doesn't
 * name (points stay within their limit), else on a new cash row.
 */
export const payRest = (
  rows: PayRow[],
  totals: Map<string, number>,
  leftBy: (rows: PayRow[]) => (currency: string) => number,
  skip: (type: string) => boolean,
) => {
  let next = rows;

  for (const currency of totals.keys()) {
    if (leftBy(next)(currency) <= 0) continue;

    const last = next.findLastIndex((row) => row.currency === currency && !skip(row.type));
    const withRow = last === -1 ? next.concat(newRow(CASH, currency)) : next;

    next = fillRest(withRow, last === -1 ? withRow.length - 1 : last, leftBy(withRow));
  }

  return next;
};

/** The rows as `deals.update` takes them: the deal's currency by type, others as a list. */
export const payloadOf = (deal: DealDetail, rows: PayRow[]) => {
  const payments: Record<string, number> = {};
  const foreignPayments: { type: string; currency: string; amount: number }[] = [];

  for (const row of rows) {
    const amount = amountOf(row);

    if (amount === 0) continue;

    if (row.currency === deal.currency) payments[row.type] = (payments[row.type] ?? 0) + amount;
    else foreignPayments.push({ type: row.type, currency: row.currency, amount });
  }

  return { payments, foreignPayments };
};

/** The rows that pay more than the deal has saved for their type and currency. */
export const raisedOf = (deal: DealDetail, rows: PayRow[]) =>
  rows.filter((row) => {
    const saved =
      row.currency === deal.currency
        ? (deal.payments[row.type] ?? 0)
        : (deal.foreignPayments.find(
            (payment) => payment.type === row.type && payment.currency === row.currency,
          )?.amount ?? 0);

    return amountOf(row) > saved;
  });

/**
 * What the API would refuse in the rows, said before they are sent: a type paid twice in one
 * currency, or one that pays alone beside other payments (`invoiced` counts the types the
 * deal's invoices paid).
 */
export const problemsOf = (types: PaymentType[], rows: PayRow[], invoiced: number) => {
  const titleOf = (type: string) => types.find((payment) => payment.type === type)?.title ?? type;
  const paying = rows.filter((row) => amountOf(row) > 0);
  const keys = paying.map((row) => `${row.type} ${row.currency}`);

  const twice = paying.filter(
    (row, index) => keys.indexOf(`${row.type} ${row.currency}`) !== index,
  );

  const alone =
    paying.length + invoiced > 1
      ? paying.filter((row) => types.find((payment) => payment.type === row.type)?.notSplit)
      : [];

  return {
    twice: [...new Set(twice.map((row) => titleOf(row.type)))],
    alone: [...new Set(alone.map((row) => titleOf(row.type)))],
  };
};
