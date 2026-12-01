import { and, eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { lookupProducts } from '#/modules/deals/catalog.ts';
import { lineAmounts, lockDeal, refreshTotals } from '#/modules/deals/lines.service.ts';
import { checkPricing, type LinePricing } from './check.ts';

// A deal's used lines are priced by the plans whenever its lines change: each line's plan
// discount is restated, and the free products plans give are its bonus lines.

type Line = typeof dealLines.$inferSelect;

/** A line's branch and department; null on both: it sells where the deal does. */
type Place = { branchId: string | null; departmentId: string | null };

/** The line's money with only the member's own discount, before plans, the coupon and vouchers. */
const ownAmounts = (line: Line) =>
  lineAmounts({ ...line, pricingDiscount: 0, couponDiscount: 0, voucherDiscount: 0 });

const dealOf = (orgId: string, dealId: string) =>
  withOrg(orgId, async (tx) => {
    const [row] = await tx
      .select({ deal: deals, pipelineId: stages.pipelineId, boardId: pipelines.boardId })
      .from(deals)
      .innerJoin(stages, eq(stages.id, deals.stageId))
      .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
      .where(eq(deals.id, dealId));

    if (!row) return null;

    const lines = await tx
      .select()
      .from(dealLines)
      .where(and(eq(dealLines.dealId, dealId), eq(dealLines.bonus, false)));

    return { ...row, lines };
  });

type Found = NonNullable<Awaited<ReturnType<typeof dealOf>>>;

/** A place as a key: lines with the same branch and department share it. */
const placeKey = ({ branchId, departmentId }: Place) => `${branchId ?? ''}:${departmentId ?? ''}`;

/** What the plans give one place's lines, and the place, which the free units it earns go to. */
type Share = { place: Place; pricing: LinePricing[] };

/**
 * What the plans give the deal's used product lines in its currency, priced as the deal stands
 * now. Each place its lines sell at prices the whole deal there and keeps its own lines' share:
 * a plan for a branch prices the lines placed in it, while the deal's total and bundles still
 * count every line. Lines placed nowhere sell at the deal's first branch and department.
 */
const pricingOf = async (
  { deal, lines, boardId, pipelineId }: Found,
  orgId: string,
): Promise<Share[]> => {
  const priced = lines.filter(
    (line) => line.used && line.productId && line.currency === deal.currency,
  );

  const query = {
    prioritizeRule: 'exclude' as const,
    // Checkout is now; the plan picks which moment its schedule reads.
    orderCreatedAt: deal.createdAt,
    totalAmount: priced.reduce((sum, line) => sum + ownAmounts(line).amount, 0),
    currency: deal.currency,
    boardId,
    pipelineId,
    stageId: deal.stageId,
    customer: deal.companyId
      ? { type: 'company' as const, id: deal.companyId }
      : deal.customerId
        ? { type: 'customer' as const, id: deal.customerId }
        : undefined,
    broker:
      deal.brokerType && deal.brokerId ? { type: deal.brokerType, id: deal.brokerId } : undefined,
    items: priced.map((line) => ({
      itemId: line.id,
      productId: line.productId ?? '',
      quantity: line.quantity,
      price: line.unitPrice,
    })),
  };

  const places = new Map(
    priced.map(({ branchId, departmentId }) => [
      placeKey({ branchId, departmentId }),
      { branchId, departmentId },
    ]),
  );

  const keyOfLine = new Map(priced.map((line) => [line.id, placeKey(line)]));

  return Promise.all(
    [...places].map(async ([key, place]) => {
      const placed = place.branchId || place.departmentId;

      const pricing = await checkPricing(orgId, {
        ...query,
        branchId: placed ? place.branchId : deal.branchIds[0],
        departmentId: placed ? place.departmentId : deal.departmentIds[0],
      });

      return { place, pricing: pricing.filter((line) => keyOfLine.get(line.itemId) === key) };
    }),
  );
};

/** The free units the plans give, by product and the place of the lines that earned them. */
const bonusesOf = (shares: Share[]) => {
  const counts = new Map<string, { productId: string; place: Place; count: number }>();

  for (const { place, pricing } of shares) {
    for (const productId of pricing.flatMap((line) => line.bonusProductIds)) {
      const key = `${productId}@${placeKey(place)}`;
      const count = (counts.get(key)?.count ?? 0) + 1;

      counts.set(key, { productId, place, count });
    }
  }

  return [...counts.values()];
};

/** Prices the deal's used product lines and writes what the plans give them. */
export const repriceDeal = async (orgId: string, dealId: string) => {
  const found = await dealOf(orgId, dealId);

  if (!found) return;

  const { deal, lines } = found;
  const shares = await pricingOf(found, orgId);

  const byLine = new Map(
    shares.flatMap(({ pricing }) => pricing.map((line) => [line.itemId, line] as const)),
  );

  const earned = bonusesOf(shares);

  const bonusProducts = await lookupProducts(orgId, [
    ...new Set(earned.map((bonus) => bonus.productId)),
  ]);

  await withOrg(orgId, async (tx) => {
    await lockDeal(tx, dealId);

    const changed = lines.flatMap((line) => {
      const value = byLine.get(line.id)?.value ?? 0;
      const pricingDiscount = Math.round(value * line.quantity);

      return pricingDiscount === line.pricingDiscount
        ? []
        : [{ line, pricingDiscount, ...lineAmounts({ ...line, pricingDiscount }) }];
    });

    await Promise.all(
      changed.map(({ line, pricingDiscount, discount, tax, amount }) =>
        tx
          .update(dealLines)
          .set({ pricingDiscount, discount, tax, amount })
          .where(eq(dealLines.id, line.id)),
      ),
    );

    const stale = await tx
      .delete(dealLines)
      .where(and(eq(dealLines.dealId, dealId), eq(dealLines.bonus, true)))
      .returning({ id: dealLines.id });

    const bonuses = earned.flatMap((bonus) => {
      const product = bonusProducts.get(bonus.productId);

      return product ? [{ ...bonus, product }] : [];
    });

    if (bonuses.length) {
      const last = Math.max(-1, ...lines.map((line) => line.order));

      await tx.insert(dealLines).values(
        bonuses.map(({ product, count, place }, index) => ({
          orgId,
          dealId,
          productId: product.id,
          name: product.name,
          unit: product.unit,
          currency: deal.currency,
          quantity: count,
          unitPrice: 0,
          amount: 0,
          bonus: true,
          ...place,
          order: last + 1 + index,
        })),
      );
    }

    if (changed.length || stale.length || bonuses.length) await refreshTotals(tx, dealId);
  });
};
