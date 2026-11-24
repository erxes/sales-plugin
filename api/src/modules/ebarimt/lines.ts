import type { dealLines } from '#/db/schema/deals.ts';
import type { ebarimtProductRules, TAX_TYPES } from '#/db/schema/ebarimt.ts';

/**
 * A sold line, in the smallest unit: `amount` is what the buyer pays for it. A deal's line or a
 * POS order's, which keep these columns alike.
 */
export type SaleLine = Pick<
  typeof dealLines.$inferSelect,
  'id' | 'productId' | 'name' | 'quantity' | 'unitPrice' | 'discount' | 'amount'
>;

/** What a product rule decides by: the products and stages it covers, and the tax it sets. */
export type TaxRule = Pick<
  typeof ebarimtProductRules.$inferSelect,
  | 'kind'
  | 'productIds'
  | 'categoryIds'
  | 'excludeProductIds'
  | 'excludeCategoryIds'
  | 'stageIds'
  | 'taxType'
  | 'taxCode'
  | 'taxPercent'
>;

const EPSILON = 1e-9;

/** Takes `quantity` of a line: the part's amount and discount, rounded to the smallest unit. */
const part = (line: SaleLine, quantity: number) => {
  const share = quantity / line.quantity;

  return { amount: Math.round(line.amount * share), discount: Math.round(line.discount * share) };
};

/**
 * Sells a main product and its sub product as one line, as product groups say:
 * as many of the pair as both lines hold; what is left stays on its own line.
 */
export const combineGroups = (
  lines: SaleLine[],
  groups: { mainProductId: string; subProductId: string }[],
) => {
  let rest = lines;
  const combined: SaleLine[] = [];

  for (const group of groups) {
    const main = rest.find((line) => line.productId === group.mainProductId);
    const sub = rest.find((line) => line.productId === group.subProductId);

    if (!main || !sub) continue;

    const quantity = Math.min(main.quantity, sub.quantity);
    const mainPart = part(main, quantity);
    const subPart = part(sub, quantity);

    combined.push({
      ...main,
      id: `${main.id}@${sub.id}`,
      quantity,
      unitPrice: main.unitPrice + sub.unitPrice,
      amount: mainPart.amount + subPart.amount,
      discount: mainPart.discount + subPart.discount,
    });

    const taken = new Map([
      [main, mainPart],
      [sub, subPart],
    ]);

    rest = rest.flatMap((line) => {
      const used = taken.get(line);

      if (!used) return [line];

      const left = line.quantity - quantity;

      return left > EPSILON
        ? [
            {
              ...line,
              quantity: left,
              amount: line.amount - used.amount,
              discount: line.discount - used.discount,
            },
          ]
        : [];
    });
  }

  return [...rest, ...combined];
};

const overlaps = (a: string[], b: string[]) => a.some((value) => b.includes(value));

/** The rule covers the product: listed or in a listed category, and not excluded. */
export const ruleCovers = (
  rule: TaxRule,
  productId: string,
  categoryPath: string[],
  stageId: string | null,
) => {
  if (rule.stageIds.length && !(stageId && rule.stageIds.includes(stageId))) return false;

  const included = rule.productIds.includes(productId) || overlaps(rule.categoryIds, categoryPath);

  const excluded =
    rule.excludeProductIds.includes(productId) || overlaps(rule.excludeCategoryIds, categoryPath);

  return included && !excluded;
};

export interface LineTax {
  taxType: (typeof TAX_TYPES)[number];
  taxCode: string | null;
  vatPercent: number;
  cityTaxPercent: number;
}

/**
 * How a line is taxed: VAT and city tax from the settings unless a rule covers
 * its product. Only VAT_ABLE lines carry VAT and city tax.
 */
export const lineTax = (
  rules: TaxRule[],
  config: { vatPercent: number; cityTaxPercent: number },
  product: { id: string; categoryPath: string[] } | null,
  stageId: string | null,
): LineTax => {
  const matching = product
    ? rules.filter((rule) => ruleCovers(rule, product.id, product.categoryPath, stageId))
    : [];

  const vat = matching.find((rule) => rule.kind === 'vat');
  const cityTax = matching.find((rule) => rule.kind === 'ctax');
  const taxType = vat?.taxType ?? 'VAT_ABLE';

  if (taxType !== 'VAT_ABLE') {
    return { taxType, taxCode: vat?.taxCode ?? null, vatPercent: 0, cityTaxPercent: 0 };
  }

  return {
    taxType,
    taxCode: vat?.taxCode ?? null,
    vatPercent: config.vatPercent,
    cityTaxPercent: cityTax?.taxPercent ?? config.cityTaxPercent,
  };
};
