import type { Product, ProductWithValues } from '@erxes/core-contract';
import type { PlaceRule, ProductScope } from '#/db/schema/places.ts';

/** A category and the ones above it, from core's tree. */
type PathOf = (categoryId: string | null) => string[];

type Line = { quantity: number; unitPrice: number };

/** Whether the rule covers the product: excluded products and categories never are. */
export const covers = (scope: ProductScope, product: Product, pathOf: PathOf) => {
  const path = pathOf(product.categoryId);

  if (scope.excludeProductIds.includes(product.id)) return false;

  if (path.some((id) => scope.excludeCategoryIds.includes(id))) return false;

  return !scope.categoryIds.length || path.some((id) => scope.categoryIds.includes(id));
};

/** How many units make the product's package, read from its field's value by key; null: none. */
export const packageSize = (product: ProductWithValues | undefined, key: string | null) => {
  const value = key ? product?.values[key] : undefined;
  const size = typeof value === 'string' ? Number(value) : value;

  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : null;
};

/**
 * Whole packages and the loose units left: 30 of a 12-pack is 24 and 6. Null
 * when there is nothing to split: less than a package, or whole packages only.
 */
export const splitQuantity = (quantity: number, size: number) => {
  if (quantity < size) return null;

  const whole = Math.floor(quantity / size) * size;
  const rest = Math.round((quantity - whole) * 10_000) / 10_000;

  return rest > 0 ? { whole, rest } : null;
};

const inRange = (value: number, above: number | null, below: number | null) =>
  (above === null || value > above) && (below === null || value < below);

const packagesMatch = (rule: PlaceRule, quantity: number, size: number | null) => {
  if (!rule.packages || size === null) return true;

  return rule.packages === 'less' ? quantity < size : quantity >= size;
};

/** Whether a line of the product matches the rule. */
const matches = (
  rule: PlaceRule,
  line: Line,
  product: Product,
  pathOf: PathOf,
  size: number | null,
) =>
  covers(rule, product, pathOf) &&
  inRange(line.quantity, rule.moreThanQuantity, rule.lessThanQuantity) &&
  inRange(line.unitPrice, rule.moreThanPrice, rule.lessThanPrice) &&
  packagesMatch(rule, line.quantity, size);

/** The branch and department of the last rule that matches, as the old plugin chose; null: none. */
export const placeOf = (
  rules: PlaceRule[],
  line: Line,
  product: Product,
  pathOf: PathOf,
  size: number | null,
) =>
  rules
    .filter((rule) => rule.branchId || rule.departmentId)
    .findLast((rule) => matches(rule, line, product, pathOf, size)) ?? null;
