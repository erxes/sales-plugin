import { randomBytes } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import type { EarnRow, EarnTable, ProductScope } from '#/db/schema/scores.ts';
import { roundPoints } from '../periods.ts';

// A campaign's earning table: base and bonus rows, each with conditions, a value per tier column
// and an optional cap. Pure: the context (tier, amounts, first purchase) is built elsewhere.

/** The column that makes a row the same for everyone. */
const ALL_TIERS = 'all';

/** The column of owners without a tier. */
const NO_TIER = 'none';

export type EarnCondition = 'minAmount' | 'maxAmount' | 'firstPurchase' | 'sources' | 'products';

/** How a row's points came about, kept on the entry so they can be explained later. */
export interface EarnCalc {
  valueType: EarnRow['valueType'];
  value: number;
  /** The tier column the value came from: `all`, a tier key, or `none`. */
  column: string;
  /** The money the row counted, and money per point. */
  amount?: number;
  ratio?: number;
  /** What a multiplier bonus multiplied. */
  basePoints?: number;
  /** The cap that cut the row's points down. */
  cap?: number;
  /** What one point pays. */
  pointValue: number;
}

interface EarnBreakdownItem {
  rowKey: string;
  name: string;
  points: number;
  calc: EarnCalc;
}

export interface EarnContext {
  /** Money per point of the wallet. */
  ratio: number;
  pointValue: number;
  tier: string | null;
  totalAmount: number;
  paidAmount: number;
  /** The amount of the items a row's products allow, by row key. */
  scopedAmounts: Record<string, number>;
  source: EarnRow['conditions']['sources'][number] | null;
  firstPurchase: boolean;
}

/** Why a campaign gave no points; an automation's history shows every one. */
export type ScoreSkip =
  | { reason: 'no-rows' }
  | { reason: 'no-tier-value'; tier: string }
  | { reason: 'conditions-not-met'; rows: { name: string; unmet: EarnCondition }[] }
  | { reason: 'no-amount'; amountSource: EarnTable['amountSource'] }
  | { reason: 'rounded-to-zero' }
  /** Spendable only after the next reset, which would clear it first. */
  | { reason: 'held-past-reset'; availableAt: string; resetsAt: string }
  /** The wallet lets only a segment's members earn. */
  | { reason: 'not-eligible' };

export const hasProducts = (scope: ProductScope | null | undefined) =>
  Boolean(
    scope &&
    (scope.productIds.length ||
      scope.excludeProductIds.length ||
      scope.categoryIds.length ||
      scope.excludeCategoryIds.length),
  );

const baseAmount = (table: EarnTable, ctx: EarnContext) =>
  table.amountSource === 'total' ? ctx.totalAmount : ctx.paidAmount;

/** A row limited to some products counts only their share of the base amount. */
const rowAmount = (table: EarnTable, row: EarnRow, ctx: EarnContext) => {
  const amount = baseAmount(table, ctx);

  if (!hasProducts(row.conditions.products)) return amount;

  const scoped = ctx.scopedAmounts[row.key] ?? 0;

  return ctx.totalAmount > 0 ? (amount * scoped) / ctx.totalAmount : 0;
};

const unmetCondition = (row: EarnRow, ctx: EarnContext): EarnCondition | undefined => {
  const { minAmount, maxAmount, firstPurchase, sources, products } = row.conditions;

  if (minAmount !== null && ctx.totalAmount < minAmount) return 'minAmount';

  if (maxAmount !== null && ctx.totalAmount > maxAmount) return 'maxAmount';

  if (firstPurchase && !ctx.firstPurchase) return 'firstPurchase';

  if (sources.length && (!ctx.source || !sources.includes(ctx.source))) return 'sources';

  if (hasProducts(products) && !ctx.scopedAmounts[row.key]) return 'products';

  return undefined;
};

/** The row's value for the owner: the `all` column, else the owner's own; a missing cell is none. */
const valueFor = (row: EarnRow, tier: string | null) => {
  const all = row.values[ALL_TIERS];

  if (all !== undefined) return { value: all, column: ALL_TIERS };

  const column = tier ?? NO_TIER;
  const own = row.values[column];

  return own === undefined ? undefined : { value: own, column };
};

/** Rows count money; the wallet's rate turns it into points. */
const rowPoints = (row: EarnRow, value: number, amount: number, ratio: number) => {
  if (row.kind === 'bonus' && row.valueType === 'fixed') return value;

  const money = row.valueType === 'multiplier' ? amount * value : (amount * value) / 100;

  return money / (ratio > 0 ? ratio : 1);
};

const capped = (value: number, cap: number | null) =>
  cap !== null && cap >= 0 ? Math.min(value, cap) : value;

const round = (value: number, rounding: EarnTable['rounding']) => {
  if (rounding === 'floor') return Math.floor(value);

  if (rounding === 'round') return Math.round(value);

  return roundPoints(value);
};

const selectedRows = (table: EarnTable, rowKeys?: string[] | null) =>
  table.rows.filter((row) => !rowKeys?.length || rowKeys.includes(row.key));

/** What the table gives: the first matching base row, and every matching bonus row on top. */
export const evaluateEarnTable = (
  table: EarnTable,
  ctx: EarnContext,
  rowKeys?: string[] | null,
) => {
  const matched = selectedRows(table, rowKeys).flatMap((row) => {
    const value = valueFor(row, ctx.tier);

    return value && !unmetCondition(row, ctx) ? [{ row, ...value }] : [];
  });

  const calcOf = (
    item: (typeof matched)[number],
    extra: Omit<EarnCalc, 'valueType' | 'value' | 'column' | 'pointValue'>,
  ): EarnCalc => ({
    valueType: item.row.valueType,
    value: item.value,
    column: item.column,
    pointValue: ctx.pointValue,
    ...extra,
  });

  const base = matched.find(({ row }) => row.kind === 'base');
  const counted = base ? rowAmount(table, base.row, ctx) : 0;
  const basePoints = base ? rowPoints(base.row, base.value, counted, ctx.ratio) : 0;

  const breakdown: EarnBreakdownItem[] = base
    ? [
        {
          rowKey: base.row.key,
          name: base.row.name,
          points: basePoints,
          calc: calcOf(base, { amount: counted, ratio: ctx.ratio }),
        },
      ]
    : [];

  for (const item of matched.filter(({ row }) => row.kind === 'bonus')) {
    const { row, value } = item;
    const amount = rowAmount(table, row, ctx);

    // ×N on the base: the base already gave one of the N.
    const earned =
      row.valueType === 'multiplier'
        ? basePoints * Math.max(value - 1, 0)
        : rowPoints(row, value, amount, ctx.ratio);

    const kept = capped(earned, row.cap);

    const how =
      row.valueType === 'multiplier'
        ? { basePoints: roundPoints(basePoints) }
        : row.valueType === 'fixed'
          ? {}
          : { amount, ratio: ctx.ratio };

    breakdown.push({
      rowKey: row.key,
      name: row.name,
      points: kept,
      calc: calcOf(item, { ...how, ...(kept < earned && row.cap !== null && { cap: row.cap }) }),
    });
  }

  return {
    total: round(
      breakdown.reduce((sum, item) => sum + item.points, 0),
      table.rounding,
    ),
    breakdown: breakdown.map((item) => ({ ...item, points: roundPoints(item.points) })),
  };
};

const needsAmount = (row: EarnRow) => !(row.kind === 'bonus' && row.valueType === 'fixed');

/**
 * Every reason the table gave nothing, not only the first: fixing one and meeting the next
 * would read as the same unexplained zero.
 */
export const explainEmptyEarn = (
  table: EarnTable,
  ctx: EarnContext,
  rowKeys?: string[] | null,
): ScoreSkip[] => {
  const selected = selectedRows(table, rowKeys);

  if (!selected.length) return [{ reason: 'no-rows' }];

  const skips: ScoreSkip[] = [];
  const valued = selected.filter((row) => valueFor(row, ctx.tier));

  if (!valued.length) skips.push({ reason: 'no-tier-value', tier: ctx.tier ?? NO_TIER });

  const candidates = valued.length ? valued : selected;

  const unmet = candidates.flatMap((row) => {
    const condition = unmetCondition(row, ctx);

    return condition ? [{ name: row.name, unmet: condition }] : [];
  });

  if (unmet.length === candidates.length) skips.push({ reason: 'conditions-not-met', rows: unmet });

  if (candidates.every(needsAmount) && !baseAmount(table, ctx)) {
    skips.push({ reason: 'no-amount', amountSource: table.amountSource });
  }

  return skips.length ? skips : [{ reason: 'rounded-to-zero' }];
};

/** What each kind of row may be, the first being the default. */
const VALUE_TYPES: Record<EarnRow['kind'], EarnRow['valueType'][]> = {
  base: ['multiplier', 'percent'],
  bonus: ['percent', 'fixed', 'multiplier'],
};

const rowKey = () => randomBytes(6).toString('base64url').toLowerCase();

/** A row as a form sends it: no key is a new row. */
export type EarnRowInput = Omit<EarnRow, 'key'> & { key?: string | undefined };

/**
 * The table as it is kept: every row named and with a value for at least one column, its value
 * type one its kind takes, and a key that stays with it (automations choose rows by key).
 */
export const normalizeEarnTable = (
  table: Omit<EarnTable, 'rows'> & { rows: EarnRowInput[] },
): EarnTable => {
  const keys = new Set<string>();

  return {
    amountSource: table.amountSource,
    rounding: table.rounding,
    rows: table.rows.map((row) => {
      const name = row.name.trim();

      if (!name) throw new ORPCError('BAD_REQUEST', { message: 'Every earning row needs a name' });

      if (!Object.keys(row.values).length) {
        throw new ORPCError('BAD_REQUEST', {
          message: `${name}: enter a value for at least one tier`,
        });
      }

      const key = row.key && !keys.has(row.key) ? row.key : rowKey();

      keys.add(key);

      const allowed = VALUE_TYPES[row.kind];

      return {
        ...row,
        key,
        name,
        valueType: allowed.includes(row.valueType) ? row.valueType : (allowed[0] ?? 'percent'),
        conditions: {
          ...row.conditions,
          products: hasProducts(row.conditions.products) ? row.conditions.products : null,
        },
      };
    }),
  };
};

/**
 * What a plain purchase of `amount` earns per tier while the table is still being edited: rows
 * without a name or a value are left out rather than refused, and rows that need products, a
 * first purchase or a source do not apply.
 */
export const previewEarnTable = (
  table: Omit<EarnTable, 'rows'> & { rows: EarnRowInput[] },
  amount: number,
  wallet: { currencyRatio: number; pointValue: number; tiers: { key: string; name: string }[] },
) => {
  const normalized = normalizeEarnTable({
    ...table,
    rows: table.rows
      .filter((row) => Object.keys(row.values).length)
      .map((row, index) => ({
        ...row,
        name: row.name.trim() || '—',
        key: row.key ?? `row${String(index)}`,
      })),
  });

  return [{ key: null, name: null }, ...wallet.tiers].map(({ key, name }) => ({
    tierKey: key,
    tierName: name,
    ...evaluateEarnTable(normalized, {
      ratio: wallet.currencyRatio,
      pointValue: wallet.pointValue,
      tier: key,
      totalAmount: amount,
      paidAmount: amount,
      scopedAmounts: {},
      source: null,
      firstPurchase: false,
    }),
  }));
};
