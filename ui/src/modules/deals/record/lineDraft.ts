import { toAmountInput } from 'erxes-ui';
import type { DealLine } from '~/lib/types.ts';

export type LineChange = {
  quantity: number;
  unitPrice: number;
  discountPercent: number;
  branchId: string | null;
};

/** The line as the API takes it back, with `change` applied. */
export const lineInput = (line: DealLine, change: LineChange) => ({
  productId: line.productId,
  name: line.name,
  unit: line.unit,
  quantity: change.quantity,
  unitPrice: change.unitPrice,
  // A fixed discount the line was given stays fixed while its percent is unchanged; the
  // pricing plans' share of it is worked out again.
  ...(line.discountPercent === 0 &&
  line.discount > line.pricingDiscount &&
  change.discountPercent === 0
    ? { discount: line.discount - line.pricingDiscount }
    : {}),
  discountPercent: change.discountPercent,
  taxPercent: line.taxPercent,
  vatApplied: line.vatApplied,
  used: line.used,
  assignedUserId: line.assignedUserId,
  branchId: change.branchId,
  departmentId: line.departmentId,
});

/** What the editor shows: the line's numbers as typed text, and its branch. */
export type Draft = { quantity: string; price: string; discount: string; branchId: string | null };

export const draftOf = (line: DealLine, currency: string): Draft => ({
  quantity: String(line.quantity),
  price: toAmountInput(line.unitPrice, currency),
  discount: String(line.discountPercent),
  branchId: line.branchId,
});

/** A number typed in the editor, or null while it is not one the line can take. */
export const parse = (text: string, max = Number.POSITIVE_INFINITY) => {
  const value = Number(text);

  return text.trim() !== '' && Number.isFinite(value) && value >= 0 && value <= max ? value : null;
};
