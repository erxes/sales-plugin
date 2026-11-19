import type { Product } from '@erxes/core-contract';
import { asc, eq } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { stagePlaces } from '#/db/schema/places.ts';
import { categoryTree, lookupProducts } from '#/modules/deals/catalog.ts';
import { lineAmounts, refreshTotals } from '#/modules/deals/lines.service.ts';
import { covers, packageSize, placeOf, splitQuantity } from './rules.ts';

type Line = typeof dealLines.$inferSelect;

type Config = typeof stagePlaces.$inferSelect;

type PathOf = Awaited<ReturnType<typeof categoryTree>>;

/** A line's money for a new quantity: a fixed discount and the plans' discount shrink with it. */
const amountsFor = (line: Line, quantity: number) => {
  const scaled = (value: number) => Math.round((value * quantity) / line.quantity);
  const pricingDiscount = scaled(line.pricingDiscount);

  const own =
    line.discountPercent === 0
      ? scaled(line.discount - line.pricingDiscount)
      : Math.round((Math.round(quantity * line.unitPrice) * line.discountPercent) / 100);

  return {
    pricingDiscount,
    ...lineAmounts({
      quantity,
      unitPrice: line.unitPrice,
      discountPercent: line.discountPercent,
      taxPercent: line.taxPercent,
      discount: own + pricingDiscount,
    }),
  };
};

/** Splits each covered line of whole packages and loose units into two lines, side by side. */
const splitLines = async (
  tx: Tx,
  config: Config,
  lines: Line[],
  products: Map<string, Product>,
  pathOf: PathOf,
) => {
  const { split } = config;

  if (!split) return;

  await Promise.all(
    lines.map(async (line, index) => {
      const product = line.productId ? products.get(line.productId) : undefined;
      const size = packageSize(product, config.packageField);
      const parts = size === null ? null : splitQuantity(line.quantity, size);

      if (!product || !parts || !covers(split, product, pathOf)) return;

      const next = lines[index + 1]?.order ?? line.order + 2;
      const { id: _id, createdAt: _c, updatedAt: _u, ...copy } = line;

      await tx
        .update(dealLines)
        .set({ quantity: parts.whole, ...amountsFor(line, parts.whole) })
        .where(eq(dealLines.id, line.id));
      await tx.insert(dealLines).values({
        ...copy,
        quantity: parts.rest,
        ...amountsFor(line, parts.rest),
        order: (line.order + next) / 2,
      });
    }),
  );
};

/** Gives each line the branch and department of the rule it matches. */
const placeLines = async (
  tx: Tx,
  config: Config,
  lines: Line[],
  products: Map<string, Product>,
  pathOf: PathOf,
) => {
  const placed = lines.flatMap((line) => {
    const product = line.productId ? products.get(line.productId) : undefined;

    const place = product
      ? placeOf(config.places, line, product, pathOf, packageSize(product, config.packageField))
      : null;

    return place ? [{ line, place }] : [];
  });

  await Promise.all(
    placed.map(({ line, place }) =>
      tx
        .update(dealLines)
        .set({ branchId: place.branchId, departmentId: place.departmentId })
        .where(eq(dealLines.id, line.id)),
    ),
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

  const [products, pathOf] = await Promise.all([
    lookupProducts(deal.orgId, productIds),
    categoryTree(deal.orgId),
  ]);

  await splitLines(tx, config, lines, products, pathOf);

  if (config.places.length) {
    const current = await linesOf(tx, deal.id);

    await placeLines(tx, config, current, products, pathOf);
    await addLineTeams(tx, deal, await linesOf(tx, deal.id));
  }

  if (config.split) await refreshTotals(tx, deal.id);
};
