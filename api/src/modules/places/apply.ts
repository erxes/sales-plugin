import type { ProductWithValues } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { asc, eq } from 'drizzle-orm';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { stagePlaces } from '#/db/schema/places.ts';
import { categoryTree, lookupProducts, productsInViews } from '#/modules/deals/catalog.ts';
import { lineAmounts, refreshTotals } from '#/modules/deals/lines.service.ts';
import { mapInSequence } from '#/modules/shared.ts';
import { type Catalog, planLine, type StageRules, viewIdsOf } from './rules.ts';

type Line = typeof dealLines.$inferSelect;

/**
 * The key of core's product field the stage keeps by id: the id stays when a member renames the
 * key. Null when the stage names none, or the field is gone.
 */
export const packageKeyOf = async (orgId: string, fieldId: string | null) => {
  if (!fieldId) return null;

  const { data } = await core
    .forOrg(orgId)
    .dataFields.list({ recordType: 'core.product' })
    .catch(passCoreError('fields'));

  return data.find((field) => field.id === fieldId)?.key ?? null;
};

/**
 * A line's money split between `whole` and `rest` of its quantity: the member's, the plans', the
 * coupon's and the vouchers' discounts shrink with it, and the two parts add up to what the line
 * had.
 */
const splitMoney = (line: Line, whole: number, rest: number) => {
  const share = (value: number) => Math.round((value * whole) / line.quantity);

  const first = {
    manualDiscount: share(line.manualDiscount),
    pricingDiscount: share(line.pricingDiscount),
    couponDiscount: share(line.couponDiscount),
    voucherDiscount: share(line.voucherDiscount),
  };

  const second = {
    manualDiscount: line.manualDiscount - first.manualDiscount,
    pricingDiscount: line.pricingDiscount - first.pricingDiscount,
    couponDiscount: line.couponDiscount - first.couponDiscount,
    voucherDiscount: line.voucherDiscount - first.voucherDiscount,
  };

  const part = (quantity: number, discounts: typeof first) => ({
    quantity,
    ...discounts,
    ...lineAmounts({ ...line, quantity, ...discounts }),
  });

  return [part(whole, first), part(rest, second)] as const;
};

/** Where a part goes: its rule's branch and department, or the line's own when none matched. */
const placeOf = (rules: StageRules, line: Line, rule: number | null) => {
  const matched = rule === null ? undefined : rules.places[rule];

  return matched
    ? { branchId: matched.branchId, departmentId: matched.departmentId }
    : { branchId: line.branchId, departmentId: line.departmentId };
};

/** Splits and places one line, the loose units right after it; true when anything changed. */
const applyToLine = async (
  tx: Tx,
  rules: StageRules,
  line: Line,
  next: number,
  product: ProductWithValues | undefined,
  catalog: Catalog,
) => {
  const [first, second] = planLine(rules, line, product, catalog);

  if (!first) return false;

  if (!second) {
    const place = placeOf(rules, line, first.rule);

    if (place.branchId === line.branchId && place.departmentId === line.departmentId) return false;

    await tx.update(dealLines).set(place).where(eq(dealLines.id, line.id));

    return true;
  }

  const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = line;
  const [whole, rest] = splitMoney(line, first.quantity, second.quantity);

  await tx
    .update(dealLines)
    .set({ ...whole, ...placeOf(rules, line, first.rule) })
    .where(eq(dealLines.id, line.id));

  await tx.insert(dealLines).values({
    ...copy,
    ...rest,
    ...placeOf(rules, line, second.rule),
    order: (line.order + next) / 2,
  });

  return true;
};

const linesOf = (tx: Tx, dealId: string) =>
  tx.select().from(dealLines).where(eq(dealLines.dealId, dealId)).orderBy(asc(dealLines.order));

/** The ids in `own` and `ids`, each once. */
const union = (own: string[], ids: (string | null)[]) => [
  ...new Set([...own, ...ids.filter((id): id is string => Boolean(id))]),
];

/** The deal belongs to its lines' branches and departments too, besides its own. */
const addLineTeams = async (tx: Tx, deal: typeof deals.$inferSelect, lines: Line[]) => {
  const branchIds = union(
    deal.branchIds,
    lines.map((line) => line.branchId),
  );

  const departmentIds = union(
    deal.departmentIds,
    lines.map((line) => line.departmentId),
  );

  if (
    branchIds.length !== deal.branchIds.length ||
    departmentIds.length !== deal.departmentIds.length
  ) {
    await tx.update(deals).set({ branchIds, departmentIds }).where(eq(deals.id, deal.id));
  }
};

/**
 * Runs the stage's product places on a deal that just entered it: splits lines into whole
 * packages and loose units, then gives each its branch and department. In the move's
 * transaction, before eBarimt reads the lines. The free units pricing plans give follow the
 * lines once they are priced again, so they are left alone. True when a line changed.
 */
export const applyPlaces = async (tx: Tx, deal: typeof deals.$inferSelect) => {
  const [config] = await tx.select().from(stagePlaces).where(eq(stagePlaces.stageId, deal.stageId));

  if (!config || (!config.split && !config.places.length)) return false;

  const lines = await linesOf(tx, deal.id);
  const productIds = lines.flatMap((line) => (line.productId ? [line.productId] : []));

  if (!productIds.length) return false;

  const [products, pathOf, views, packageKey] = await Promise.all([
    lookupProducts(deal.orgId, productIds),
    categoryTree(deal.orgId),
    productsInViews(deal.orgId, viewIdsOf(config)),
    packageKeyOf(deal.orgId, config.packageField),
  ]);

  const rules: StageRules = { split: config.split, places: config.places, packageKey };
  const catalog = { pathOf, views };

  // A split's loose units go between the line and the one after it.
  const steps = lines.flatMap((line, index) =>
    line.bonus ? [] : [{ line, next: lines[index + 1]?.order ?? line.order + 2 }],
  );

  const changes = await mapInSequence(steps, ({ line, next }) =>
    applyToLine(
      tx,
      rules,
      line,
      next,
      line.productId ? products.get(line.productId) : undefined,
      catalog,
    ),
  );

  if (!changes.includes(true)) return false;

  await addLineTeams(tx, deal, await linesOf(tx, deal.id));
  await refreshTotals(tx, deal.id);

  return true;
};
