import { inBase } from '@sales/api/money';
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

/** Money in the deal's currency, and apart, by currency, what it holds no rate for yet. */
export interface DealMoney {
  base: number;
  uncounted: Map<string, number>;
}

/** Amounts, each with its currency, added up in the deal's currency at the deal's rates. */
const inDealMoney = (deal: DealDetail, entries: [number, string][]): DealMoney => {
  const uncounted = new Map<string, number>();
  let base = 0;

  for (const [amount, currency] of entries) {
    const converted = amount === 0 ? 0 : inBase(amount, currency, deal.currency, deal.rates);

    if (converted === null) uncounted.set(currency, (uncounted.get(currency) ?? 0) + amount);
    else base += converted;
  }

  return { base, uncounted };
};

/** What the used lines come to in the deal's currency: their `baseAmount`, as the deal's total. */
export const totalOf = (deal: DealDetail) =>
  inDealMoney(
    deal,
    deal.lines
      .filter((line) => line.used)
      .map((line): [number, string] =>
        line.baseAmount === null ? [line.amount, line.currency] : [line.baseAmount, deal.currency],
      ),
  );

/** What is paid: the rows, and what the deal's invoices paid. */
export const paidOf = (deal: DealDetail, online: Set<string>, rows: PayRow[]) =>
  inDealMoney(deal, [
    ...Object.entries(deal.payments)
      .filter(([type]) => online.has(type))
      .map(([, amount]): [number, string] => [amount, deal.currency]),
    ...rows.map((row): [number, string] => [amountOf(row), row.currency]),
  ]);

/** What the deal has saved as paid. */
export const savedPaidOf = (deal: DealDetail) =>
  inDealMoney(deal, [
    ...Object.values(deal.payments).map((amount): [number, string] => [amount, deal.currency]),
    ...deal.foreignPayments.map((payment): [number, string] => [payment.amount, payment.currency]),
  ]);

/** The figures of `money`: the deal's currency first, then each it holds no rate for. */
export const amountsOf = (deal: DealDetail, money: DealMoney): [string, number][] => [
  [deal.currency, money.base],
  ...money.uncounted,
];

/** The currencies the deal's lines are in, its own first. */
export const currenciesOf = (deal: DealDetail) => [
  ...new Set([deal.currency, ...deal.lines.map((line) => line.currency)]),
];

/**
 * The row paying what is left (at most `max`, a points limit), with the other rows' amounts as
 * they are; `left` is in the deal's currency, which the row is in.
 */
const fillRest = (rows: PayRow[], index: number, left: number, max?: number) => {
  const row = rows[index];

  if (!row) return rows;

  const rest = left + amountOf(row);
  const amount = Math.max(0, Math.min(rest, max ?? rest));

  return rows.with(index, { ...row, text: amount ? toAmountInput(amount, row.currency) : '' });
};

/**
 * A card pressed: its type's row in the deal's `currency`, paying what is left (at most `max`),
 * or, when the type has a row, the rows without it.
 */
export const toggleRow = (
  rows: PayRow[],
  type: string,
  currency: string,
  leftBy: (rows: PayRow[]) => number,
  max?: number,
) => {
  if (rows.some((row) => row.type === type)) return rows.filter((row) => row.type !== type);

  const added = rows.concat(newRow(type, currency));

  return fillRest(added, added.length - 1, leftBy(added), max);
};

/**
 * Pays what is left in the deal's `currency`: on its last row in it whose type `skip` doesn't
 * name (points stay within their limit), else on a new cash row.
 */
export const payRest = (
  rows: PayRow[],
  currency: string,
  leftBy: (rows: PayRow[]) => number,
  skip: (type: string) => boolean,
) => {
  if (leftBy(rows) <= 0) return rows;

  const last = rows.findLastIndex((row) => row.currency === currency && !skip(row.type));
  const withRow = last === -1 ? rows.concat(newRow(CASH, currency)) : rows;

  return fillRest(withRow, last === -1 ? withRow.length - 1 : last, leftBy(withRow));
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
