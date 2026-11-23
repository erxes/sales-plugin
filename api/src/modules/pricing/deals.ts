import { and, eq } from 'drizzle-orm';
import { withOrg } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { lookupProducts } from '#/modules/deals/catalog.ts';
import { lineAmounts, lockDeal, refreshTotals } from '#/modules/deals/lines.service.ts';
import { checkPricing } from './check.ts';

// A deal's used lines are priced by the plans whenever its lines change: each line's plan
// discount is restated, and the free products plans give are its bonus lines.

type Line = typeof dealLines.$inferSelect;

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

/**
 * What the plans give the deal's used product lines in its currency, priced as the deal
 * stands now.
 */
const pricingOf = ({ deal, lines, boardId, pipelineId }: Found, orgId: string) => {
  const priced = lines.filter(
    (line) => line.used && line.productId && line.currency === deal.currency,
  );

  if (!priced.length) return Promise.resolve([]);

  return checkPricing(orgId, {
    prioritizeRule: 'exclude',
    // Checkout is now; the plan picks which moment its schedule reads.
    orderCreatedAt: deal.createdAt,
    totalAmount: priced.reduce((sum, line) => sum + ownAmounts(line).amount, 0),
    currency: deal.currency,
    branchId: deal.branchIds[0],
    departmentId: deal.departmentIds[0],
    boardId,
    pipelineId,
    stageId: deal.stageId,
    customer: deal.companyId
      ? { type: 'company', id: deal.companyId }
      : deal.customerId
        ? { type: 'customer', id: deal.customerId }
        : undefined,
    broker:
      deal.brokerType && deal.brokerId ? { type: deal.brokerType, id: deal.brokerId } : undefined,
    items: priced.map((line) => ({
      itemId: line.id,
      productId: line.productId ?? '',
      quantity: line.quantity,
      price: line.unitPrice,
    })),
  });
};

/** Prices the deal's used product lines and writes what the plans give them. */
export const repriceDeal = async (orgId: string, dealId: string) => {
  const found = await dealOf(orgId, dealId);

  if (!found) return;

  const { deal, lines } = found;
  const pricing = await pricingOf(found, orgId);

  const byLine = new Map(pricing.map((line) => [line.itemId, line]));
  const bonusCounts = new Map<string, number>();

  for (const productId of pricing.flatMap((line) => line.bonusProductIds)) {
    bonusCounts.set(productId, (bonusCounts.get(productId) ?? 0) + 1);
  }

  const bonusProducts = await lookupProducts(orgId, [...bonusCounts.keys()]);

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

    const bonuses = [...bonusCounts].flatMap(([productId, count]) => {
      const product = bonusProducts.get(productId);

      return product ? [{ product, count }] : [];
    });

    if (bonuses.length) {
      const last = Math.max(-1, ...lines.map((line) => line.order));

      await tx.insert(dealLines).values(
        bonuses.map(({ product, count }, index) => ({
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
          order: last + 1 + index,
        })),
      );
    }

    if (changed.length || stale.length || bonuses.length) await refreshTotals(tx, dealId);
  });
};
