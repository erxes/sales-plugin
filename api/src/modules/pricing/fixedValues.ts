import type { Product } from '@erxes/core-contract';
import { passCoreError, type PluginMember } from '@erxes/plugin-sdk';
import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { core, permission } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { pricingFixedValues, pricingPlans } from '#/db/schema/pricing.ts';
import { lookupProducts } from '#/modules/deals/catalog.ts';
import { callsCore, readsCore, writes } from '#/orpc.ts';
import { columnsOf, CountedPage, found, Id, Removed } from '#/modules/shared.ts';
import { configChanged } from '#/modules/pos/client/revision.ts';
import { pricingLookups } from './lookups.ts';
import { productsOfPlan } from './products.ts';
import { FixedValueInput, FixedValueRow } from './schemas.ts';

// A `fixed` plan sells each of its products at a price of its own.

const view = permission('pricing.view');
const manage = permission('pricing.manage');
const columns = columnsOf(pricingFixedValues);
const onePlan = found('pricing plan');

/** `saved`: has its price; `new`: on the plan without one yet; `stale`: priced, but off the plan now. */
const FixedPriceLine = z.object({
  id: z.string().nullable(),
  productId: z.string(),
  productName: z.string(),
  code: z.string().nullable(),
  unit: z.string().nullable(),
  /** Core's price now, or when it was set. */
  unitPrice: z.number(),
  /** The fixed price, or core's price while it has none. */
  newPrice: z.number(),
  productStatus: z.enum(['active', 'archived']).nullable(),
  status: z.enum(['saved', 'new', 'stale']),
});

/** The plan's products with their fixed prices, then the priced products no longer on it. */
const page = readsCore(view)
  .route({
    summary: "List a fixed plan's products and fixed prices, then priced ones now off it, paged",
  })
  .input(
    z.object({
      planId: Id,
      search: z.string().trim().max(200).optional(),
      offset: z.int().min(0).default(0),
      limit: z.int().min(1).max(200).default(50),
    }),
  )
  .output(CountedPage(FixedPriceLine))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { plan, saved } = await inOrg(async (tx) => ({
      plan: onePlan(await tx.select().from(pricingPlans).where(eq(pricingPlans.id, input.planId))),
      saved: await tx
        .select(columns)
        .from(pricingFixedValues)
        .where(eq(pricingFixedValues.planId, input.planId))
        .orderBy(asc(pricingFixedValues.code), asc(pricingFixedValues.id)),
    }));

    const onPlan = await productsOfPlan(plan, pricingLookups(member.orgId));
    const onPlanIds = new Set(onPlan.map((product) => product.id));
    const staleIds = saved.flatMap((row) => (onPlanIds.has(row.productId) ? [] : [row.productId]));
    const stale = await lookupProducts(member.orgId, staleIds);
    const byProduct = new Map(saved.map((row) => [row.productId, row]));
    const search = input.search?.toLowerCase();

    const lines = [
      ...onPlan.map((product) => ({ productId: product.id, product })),
      ...staleIds.map((productId) => ({ productId, product: stale.get(productId) })),
    ]
      .map(({ productId, product }) => {
        const row = byProduct.get(productId);

        return {
          id: row?.id ?? null,
          productId,
          productName: product?.name ?? productId,
          code: product?.code ?? row?.code ?? null,
          unit: product?.unit ?? row?.unit ?? null,
          unitPrice: product?.price ?? row?.unitPrice ?? 0,
          newPrice: row?.newPrice ?? product?.price ?? 0,
          productStatus: product?.status ?? null,
          status: !row
            ? ('new' as const)
            : onPlanIds.has(productId)
              ? ('saved' as const)
              : ('stale' as const),
        };
      })
      .filter(
        (line) =>
          !search ||
          line.productName.toLowerCase().includes(search) ||
          Boolean(line.code?.toLowerCase().includes(search)),
      );

    return {
      items: lines.slice(input.offset, input.offset + input.limit),
      totalCount: lines.length,
    };
  });

const valuesOf = (product: Product | undefined) => ({
  code: product?.code ?? null,
  unit: product?.unit ?? null,
  unitPrice: product?.price ?? 0,
});

/**
 * Writes the fixed prices, each replacing the product's one on the plan. A POS base plan's are in
 * the prices its tills pull.
 */
const upsert = async (
  tx: Tx,
  member: PluginMember,
  planId: string,
  values: (z.infer<typeof FixedValueInput> & ReturnType<typeof valuesOf>)[],
) => {
  const saved = await tx
    .insert(pricingFixedValues)
    .values(
      values.map((value) => ({ ...value, orgId: member.orgId, planId, createdBy: member.userId })),
    )
    .onConflictDoUpdate({
      target: [pricingFixedValues.orgId, pricingFixedValues.planId, pricingFixedValues.productId],
      set: {
        newPrice: sql.raw('excluded.new_price'),
        code: sql.raw('excluded.code'),
        unit: sql.raw('excluded.unit'),
        unitPrice: sql.raw('excluded.unit_price'),
        updatedBy: member.userId,
      },
    })
    .returning(columns);

  await configChanged(tx);

  return saved;
};

/** Sets products' fixed prices on the plan, each replacing the one it had. */
const save = callsCore(manage)
  .route({
    summary: "Set up to 500 products' fixed prices on a pricing plan, in smallest currency units",
  })
  .input(z.object({ planId: Id, values: z.array(FixedValueInput).min(1).max(500) }))
  .output(z.array(FixedValueRow))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const products = await lookupProducts(
      member.orgId,
      input.values.map((value) => value.productId),
    );

    return inOrg(async (tx) => {
      onePlan(
        await tx
          .select({ id: pricingPlans.id })
          .from(pricingPlans)
          .where(eq(pricingPlans.id, input.planId)),
      );

      return upsert(
        tx,
        member,
        input.planId,
        input.values.map((value) => ({ ...value, ...valuesOf(products.get(value.productId)) })),
      );
    });
  });

const remove = writes(manage)
  .route({ summary: "Remove a product's fixed price from a pricing plan" })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx } }) => {
    const removed = found('fixed price')(
      await tx
        .delete(pricingFixedValues)
        .where(eq(pricingFixedValues.id, input.id))
        .returning({ id: pricingFixedValues.id }),
    );

    await configChanged(tx);

    return removed;
  });

/** The product with exactly this code, or none. */
const productByCode = async (orgId: string, code: string) => {
  const matches = await core
    .forOrg(orgId)
    .products.list({ search: code, all: true, limit: 30 })
    .catch(passCoreError('products'));

  return matches.data.find((product) => product.code?.toLowerCase() === code.toLowerCase());
};

/** In batches of eight, so a long sheet does not ask core everything at once. */
const inBatches = async <T, R>(items: T[], work: (item: T) => Promise<R>): Promise<R[]> => {
  if (!items.length) return [];

  const done = await Promise.all(items.slice(0, 8).map(work));

  return [...done, ...(await inBatches(items.slice(8), work))];
};

/** Fixed prices from a sheet of product codes; the codes core has no product for come back. */
const importValues = callsCore(manage)
  .route({
    summary: 'Import fixed prices by product code into a plan; returns the codes with no product',
  })
  .input(
    z.object({
      planId: Id,
      rows: z
        .array(
          z.object({ code: z.string().trim().min(1).max(100), newPrice: z.int().min(0).max(1e11) }),
        )
        .min(1)
        .max(2000),
    }),
  )
  .output(z.object({ count: z.number(), notFound: z.array(z.string()) }))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const codes = [...new Set(input.rows.map((row) => row.code))];

    const products = new Map(
      (
        await inBatches(
          codes,
          async (code) => [code, await productByCode(member.orgId, code)] as const,
        )
      ).flatMap(([code, product]) => (product ? [[code, product] as const] : [])),
    );

    const rows = input.rows.flatMap((row) => {
      const product = products.get(row.code);

      return product ? [{ product, newPrice: row.newPrice }] : [];
    });

    // The last row of a product stands.
    const latest = [...new Map(rows.map((row) => [row.product.id, row])).values()];

    await inOrg(async (tx) => {
      onePlan(
        await tx
          .select({ id: pricingPlans.id })
          .from(pricingPlans)
          .where(eq(pricingPlans.id, input.planId)),
      );

      if (!latest.length) return;

      await upsert(
        tx,
        member,
        input.planId,
        latest.map(({ product, newPrice }) => ({
          productId: product.id,
          newPrice,
          ...valuesOf(product),
        })),
      );
    });

    return {
      count: latest.length,
      notFound: codes.filter((code) => !products.has(code)),
    };
  });

export const fixedValueProcedures = { page, save, remove, import: importValues };
