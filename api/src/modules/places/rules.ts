import type { Product, ProductWithValues } from '@erxes/core-contract';
import type { PlaceRule, ProductScope } from '#/db/schema/places.ts';

/** What the rules read of core's catalog besides the products. */
export interface Catalog {
  /** A category and the ones above it, from core's tree. */
  pathOf: (categoryId: string | null) => string[];
  /** The products each product view the rules name holds now, by view id. */
  views: Map<string, Set<string>>;
}

type Line = { quantity: number; unitPrice: number };

/** What a stage does to a deal's lines: the split, the place rules and the package size's key. */
export interface StageRules {
  split: ProductScope | null;
  places: PlaceRule[];
  /** The key of core's product field holding the package size; null: none. */
  packageKey: string | null;
}

/** The product views the stage's rules name, each once. */
export const viewIdsOf = ({ split, places }: Pick<StageRules, 'split' | 'places'>) => [
  ...new Set([...(split?.viewIds ?? []), ...places.flatMap((rule) => rule.viewIds)]),
];

/** Whether the scope covers the product: an excluded product, category or tag never is. */
const covers = (scope: ProductScope, product: Product, catalog: Catalog) => {
  const path = catalog.pathOf(product.categoryId);
  const tagged = (tagIds: string[]) => product.tagIds.some((id) => tagIds.includes(id));

  if (scope.excludeProductIds.includes(product.id)) return false;

  if (path.some((id) => scope.excludeCategoryIds.includes(id)) || tagged(scope.excludeTagIds)) {
    return false;
  }

  return (
    (!scope.categoryIds.length || path.some((id) => scope.categoryIds.includes(id))) &&
    (!scope.tagIds.length || tagged(scope.tagIds)) &&
    (!scope.viewIds.length ||
      scope.viewIds.some((id) => catalog.views.get(id)?.has(product.id) ?? false))
  );
};

/** How many units make the product's package, read from its field's value by key; null: none. */
const packageSize = (product: ProductWithValues | undefined, key: string | null) => {
  const value = key ? product?.values[key] : undefined;
  const size = typeof value === 'string' ? Number(value) : value;

  return typeof size === 'number' && Number.isFinite(size) && size > 0 ? size : null;
};

/**
 * Whole packages and the loose units left: 30 of a 12-pack is 24 and 6. Null
 * when there is nothing to split: less than a package, or whole packages only.
 */
const splitQuantity = (quantity: number, size: number) => {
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

/** Whether a line of the product matches the rule; a rule that names no place never does. */
const matches = (
  rule: PlaceRule,
  line: Line,
  product: Product,
  catalog: Catalog,
  size: number | null,
) =>
  Boolean(rule.branchId || rule.departmentId) &&
  covers(rule, product, catalog) &&
  inRange(line.quantity, rule.moreThanQuantity, rule.lessThanQuantity) &&
  inRange(line.unitPrice, rule.moreThanPrice, rule.lessThanPrice) &&
  packagesMatch(rule, line.quantity, size);

/** One part of a line once the stage has run: how many, and the place rule it went by. */
export interface PlannedPart {
  quantity: number;
  /** The line's whole packages or its loose units, once split; null: the whole line. */
  part: 'whole' | 'loose' | null;
  /** The index in `places` of the last rule the part matches, as the old plugin chose; null: none. */
  rule: number | null;
}

/**
 * What entering the stage does to a line: when the split covers it, its whole packages and its
 * loose units become two parts, and each part goes by the last place rule it matches. A line
 * that matches none keeps its branch and department.
 */
export const planLine = (
  rules: StageRules,
  line: Line,
  product: ProductWithValues | undefined,
  catalog: Catalog,
): PlannedPart[] => {
  const size = packageSize(product, rules.packageKey);

  const parts =
    rules.split && product && size !== null && covers(rules.split, product, catalog)
      ? splitQuantity(line.quantity, size)
      : null;

  const quantities = parts
    ? [
        { quantity: parts.whole, part: 'whole' as const },
        { quantity: parts.rest, part: 'loose' as const },
      ]
    : [{ quantity: line.quantity, part: null }];

  return quantities.map(({ quantity, part }) => {
    const index = product
      ? rules.places.findLastIndex((rule) =>
          matches(rule, { quantity, unitPrice: line.unitPrice }, product, catalog, size),
        )
      : -1;

    return { quantity, part, rule: index < 0 ? null : index };
  });
};
