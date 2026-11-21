import type { Client } from '@sales/api';
import { fromAmountInput, toAmountInput } from 'erxes-ui';
import type { DealLine } from '~/lib/types.ts';

/** A line as `dealLines.add` and `dealLines.update` take it. */
export type LineInput = Parameters<Client['dealLines']['update']>[0]['line'];

/** What one edit changes on a line; the rest stays as it is. */
export type LineChange = Partial<LineInput>;

/** The line as the API takes it back, with `change` applied. */
export const lineInput = (line: DealLine, change: LineChange = {}): LineInput => ({
  productId: line.productId,
  name: line.name,
  unit: line.unit,
  quantity: line.quantity,
  currency: line.currency,
  unitPrice: line.unitPrice,
  discountPercent: line.discountPercent,
  manualDiscount: line.manualDiscount,
  taxPercent: line.taxPercent,
  vatApplied: line.vatApplied,
  used: line.used,
  assignedUserId: line.assignedUserId,
  branchId: line.branchId,
  departmentId: line.departmentId,
  startDate: line.startDate,
  endDate: line.endDate,
  ...change,
});

/** quantity × unit price, before discounts and tax. */
export const grossOf = (line: Pick<DealLine, 'quantity' | 'unitPrice'>) =>
  Math.round(line.quantity * line.unitPrice);

/** Another product on the line: its name, unit, currency and price become the new product's. */
export const productChange = (productId: string): LineChange => ({
  productId,
  name: undefined,
  unit: undefined,
  currency: undefined,
  unitPrice: undefined,
});

/**
 * The line in another currency. Back in its product's own currency it takes the product's price;
 * otherwise the price keeps the number it shows, for the member to correct.
 */
export const currencyChange = (
  line: DealLine,
  currency: string,
  productCurrency: string | undefined,
): LineChange => ({
  currency,
  unitPrice:
    line.productId && productCurrency === currency
      ? undefined
      : fromAmountInput(toAmountInput(line.unitPrice, line.currency), currency),
});

/**
 * The member's own discount as typed: "10%" is a percent of the line, a plain number an amount
 * in the line's currency, an empty box none. Null while it is neither.
 */
export const discountChange = (text: string, currency: string): LineChange | null => {
  const typed = text.trim().replaceAll(',', '');

  if (typed === '') return { discountPercent: 0, manualDiscount: 0 };

  const percent = /^(\d+(?:\.\d+)?)\s*%$/.exec(typed);

  if (percent) {
    const value = Number(percent[1]);

    return value <= 100 ? { discountPercent: value, manualDiscount: 0 } : null;
  }

  if (!/^\d+(?:\.\d+)?$/.test(typed)) return null;

  return { discountPercent: 0, manualDiscount: fromAmountInput(typed, currency) };
};

/** The member's own discount as the box shows it: "10%", the amount, or nothing. */
export const discountText = (line: DealLine) => {
  if (line.discountPercent > 0) return `${String(line.discountPercent)}%`;

  return line.manualDiscount > 0 ? toAmountInput(line.manualDiscount, line.currency) : '';
};

/**
 * A unit price typed by a member who may not change prices: a lower one becomes their discount
 * on the line (the difference times the quantity); a higher one they may not set (null).
 */
export const lowerPrice = (line: DealLine, unitPrice: number): LineChange | null =>
  unitPrice > line.unitPrice
    ? null
    : {
        discountPercent: 0,
        manualDiscount: Math.round((line.unitPrice - unitPrice) * line.quantity),
      };
