import type { ProductWithValues } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { asc, eq } from 'drizzle-orm';
import { core } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { stagePlaces } from '#/db/schema/places.ts';
import { categoryTree, lookupProducts } from '#/modules/deals/catalog.ts';
import { lineAmounts, refreshTotals } from '#/modules/deals/lines.service.ts';
import { covers, packageSize, placeOf, splitQuantity } from './rules.ts';

type Line = typeof dealLines.$inferSelect;

type Config = typeof stagePlaces.$inferSelect;

type PathOf = Awaited<ReturnType<typeof categoryTree>>;

/** The stage's settings, with its package size field's key as core names it now. */
type Rules = Config & { packageKey: string | null };

/**
 * The key of core's product field the stage keeps by id: the id stays when a member renames the
 * key. Null when the stage names none, or the field is gone.
 */
const packageKeyOf = async (orgId: string, fieldId: string | null) => {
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

/** Splits each covered line of whole packages and loose units into two lines, side by side. */
const splitLines = async (
  tx: Tx,
  config: Rules,
  lines: Line[],
  products: Map<string, ProductWithValues>,
  pathOf: PathOf,
) => {
  const { split } = config;

  if (!split) return;

  const splitLine = async (line: Line, index: number) => {
    const product = line.productId ? products.get(line.productId) : undefined;
    const size = packageSize(product, config.packageKey);
    const parts = size === null ? null : splitQuantity(line.quantity, size);

    if (!product || !parts || !covers(split, product, pathOf)) return;

    const next = lines[index + 1]?.order ?? line.order + 2;
    const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = line;
    const [whole, rest] = splitMoney(line, parts.whole, parts.rest);

    await tx.update(dealLines).set(whole).where(eq(dealLines.id, line.id));
    await tx.insert(dealLines).values({ ...copy, ...rest, order: (line.order + next) / 2 });
  };

  // One line at a time: the transaction holds one connection.
  await lines.reduce<Promise<unknown>>(
    (previous, line, index) => previous.then(() => splitLine(line, index)),
    Promise.resolve(),
  );
};

/** Gives each line the branch and department of the rule it matches. */
const placeLines = async (
  tx: Tx,
  config: Rules,
  lines: Line[],
  products: Map<string, ProductWithValues>,
  pathOf: PathOf,
) => {
  const placed = lines.flatMap((line) => {
    const product = line.productId ? products.get(line.productId) : undefined;

    const place = product
      ? placeOf(config.places, line, product, pathOf, packageSize(product, config.packageKey))
      : null;

    return place ? [{ line, place }] : [];
  });

  await placed.reduce<Promise<unknown>>(
    (previous, { line, place }) =>
      previous.then(() =>
        tx
          .update(dealLines)
          .set({ branchId: place.branchId, departmentId: place.departmentId })
          .where(eq(dealLines.id, line.id)),
      ),
    Promise.resolve(),
  );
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
 * Runs the stage's product places on a deal that just entered it: splits lines
 * into whole packages and loose units, then gives each its branch and department.
 * In the move's transaction, before eBarimt reads the lines.
 */
export const applyPlaces = async (tx: Tx, deal: typeof deals.$inferSelect) => {
  const [config] = await tx.select().from(stagePlaces).where(eq(stagePlaces.stageId, deal.stageId));

  if (!config || (!config.split && !config.places.length)) return;

  const lines = await linesOf(tx, deal.id);
  const productIds = lines.flatMap((line) => (line.productId ? [line.productId] : []));

  if (!productIds.length) return;

  const [products, pathOf, packageKey] = await Promise.all([
    lookupProducts(deal.orgId, productIds),
    categoryTree(deal.orgId),
    packageKeyOf(deal.orgId, config.packageField),
  ]);

  const rules = { ...config, packageKey };

  await splitLines(tx, rules, lines, products, pathOf);

  if (config.places.length) {
    const current = await linesOf(tx, deal.id);

    await placeLines(tx, rules, current, products, pathOf);
    await addLineTeams(tx, deal, await linesOf(tx, deal.id));
  }

  if (config.split) await refreshTotals(tx, deal.id);
};
