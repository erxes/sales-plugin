import { ConditionGroup, type ConditionRule } from '@erxes/core-contract';
import { escapeLike } from '@erxes/plugin-sdk/filter';
import { and, asc, count, desc, eq, ilike, isNull, ne, or, type SQL, sql } from 'drizzle-orm';
import type { AnyPgColumn } from 'drizzle-orm/pg-core';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { pricingPlans } from '#/db/schema/pricing.ts';
import { orgCurrency } from '#/modules/deals/catalog.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { columnsOf, CountedCursorPage, found, Id, Ids, Removed } from '#/modules/shared.ts';
import { configChanged } from '#/modules/pos/client/revision.ts';
import { posFor } from '#/modules/pos/pos.service.ts';
import { reads, readsCore, writes } from '#/orpc.ts';
import { checkPricing, holdsAt, savedPlace } from './check.ts';
import { productDiscounts } from './discounts.ts';
import { pricingLookups } from './lookups.ts';
import { planValues, reachOf } from './plans.service.ts';
import { allowedProducts } from './products.ts';
import { previewSale } from './preview.ts';
import {
  CheckInput,
  LinePricingRow,
  PlanInput,
  PlanRow,
  PreviewInput,
  PreviewRow,
  ReachInput,
} from './schemas.ts';

const view = permission('pricing.view');
const manage = permission('pricing.manage');
const columns = columnsOf(pricingPlans);
const one = found('pricing plan');

type Plan = typeof pricingPlans.$inferSelect;

const hasAny = (column: AnyPgColumn) => sql<boolean>`jsonb_array_length(${column}) > 0`;

/** The plans' filter bar: `subject.<column>`, as the UI's fields name them. */
const planFields = (productPlans: SQL): ListFields => ({
  'subject.name': { expr: pricingPlans.name, type: 'text' },
  'subject.status': { expr: pricingPlans.status, type: 'select' },
  'subject.type': { expr: pricingPlans.type, type: 'select' },
  'subject.priority': { expr: sql`coalesce(${pricingPlans.priority}, 'none')`, type: 'select' },
  'subject.applyType': { expr: pricingPlans.applyType, type: 'select' },
  'subject.productId': { expr: productPlans, type: 'product', array: true },
  'subject.branchIds': { expr: pricingPlans.branchIds, type: 'select', array: true, teams: true },
  'subject.departmentIds': {
    expr: pricingPlans.departmentIds,
    type: 'select',
    array: true,
    teams: true,
  },
  'subject.pipelineId': { expr: pricingPlans.pipelineId, type: 'select' },
  'subject.startDate': { expr: pricingPlans.startDate, type: 'date' },
  'subject.endDate': { expr: pricingPlans.endDate, type: 'date' },
  'subject.hasPriceRules': { expr: hasAny(pricingPlans.priceRules), type: 'boolean' },
  'subject.hasQuantityRules': { expr: hasAny(pricingPlans.quantityRules), type: 'boolean' },
  'subject.hasExpiryRules': { expr: hasAny(pricingPlans.expiryRules), type: 'boolean' },
  'subject.hasConditionRules': { expr: hasAny(pricingPlans.conditionRules), type: 'boolean' },
  'subject.scheduled': { expr: hasAny(pricingPlans.activeWindows), type: 'boolean' },
  'subject.createdBy': { expr: pricingPlans.createdBy, type: 'member' },
  'subject.createdAt': { expr: pricingPlans.createdAt, type: 'date' },
  'subject.updatedAt': { expr: pricingPlans.updatedAt, type: 'date' },
});

/** The products the filter's product rules name. */
const productsIn = (group: ConditionGroup | undefined): string[] =>
  (group?.rules ?? []).flatMap((rule) => {
    if ('rules' in rule) return productsIn(rule);

    const { path, value }: ConditionRule = rule;

    if (path !== 'subject.productId') return [];

    return (Array.isArray(value) ? value : [value]).filter(
      (id): id is string => typeof id === 'string',
    );
  });

/**
 * Each plan's products among `productIds`, as SQL the product field compares with: a product
 * a plan prices through its categories, tags or views counts too.
 */
const productPlans = async (orgId: string, plans: Plan[], productIds: string[]) => {
  if (!productIds.length) return sql`'{}'::text[]`;

  const lookups = pricingLookups(orgId);

  const pairs = (
    await Promise.all(
      plans.map(async (plan) =>
        (await allowedProducts(plan, productIds, lookups)).map((productId) => [plan.id, productId]),
      ),
    )
  ).flat();

  return sql`coalesce((select array_agg(pair ->> 1) from jsonb_array_elements(${JSON.stringify(pairs)}::jsonb) pair where pair ->> 0 = ${pricingPlans.id}), '{}'::text[])`;
};

const Filters = z.object({
  search: z.string().trim().max(200).optional(),
  filter: z
    .string()
    .max(20_000)
    .transform((text, ctx) => {
      try {
        return ConditionGroup.parse(JSON.parse(text));
      } catch {
        ctx.addIssue({ code: 'custom', message: 'The filter is not a condition group' });

        return z.NEVER;
      }
    })
    .optional(),
});

/** Recently changed first; `nextCursor` is the id to pass for the next page. */
const list = readsCore(view)
  .route({
    summary: 'List pricing plans, recently changed first, searched by name, filtered and paged',
  })
  .input(Filters.extend({ cursor: Id.optional(), limit: z.int().min(1).max(100).default(30) }))
  .output(CountedCursorPage(PlanRow))
  .handler(async ({ input: { cursor, limit, search, filter }, context: { member, inOrg } }) => {
    const productIds = productsIn(filter);
    const plans = productIds.length ? await inOrg((tx) => tx.select().from(pricingPlans)) : [];
    const products = await productPlans(member.orgId, plans, productIds);

    return inOrg(async (tx) => {
      const where = and(
        search ? ilike(pricingPlans.name, `%${escapeLike(search)}%`) : undefined,
        compileListFilter(planFields(products), filter, member.userId),
      );

      const after = cursor
        ? sql`(${pricingPlans.updatedAt}, ${pricingPlans.id}) < (select updated_at, id from ${pricingPlans} where id = ${cursor})`
        : undefined;

      const [rows, [total]] = await Promise.all([
        tx
          .select(columns)
          .from(pricingPlans)
          .where(and(where, after))
          .orderBy(desc(pricingPlans.updatedAt), desc(pricingPlans.id))
          .limit(limit + 1),
        tx.select({ total: count() }).from(pricingPlans).where(where),
      ]);

      const items = rows.slice(0, limit);

      return {
        items,
        nextCursor: rows.length > limit ? (items.at(-1)?.id ?? null) : null,
        totalCount: total?.total ?? 0,
      };
    });
  });

const get = readsCore(view)
  .route({ summary: 'Get one pricing plan' })
  .input(z.object({ id: Id }))
  .output(PlanRow)
  .handler(({ input, context: { inOrg } }) =>
    inOrg(async (tx) =>
      one(await tx.select(columns).from(pricingPlans).where(eq(pricingPlans.id, input.id))),
    ),
  );

const create = writes(manage)
  .route({
    summary: 'Create a pricing plan: its price or discount, products, and where and when it holds',
  })
  .input(PlanInput)
  .output(PlanRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const created = one(
      await tx
        .insert(pricingPlans)
        .values({ ...(await planValues(tx, input)), orgId: member.orgId, createdBy: member.userId })
        .returning(columns),
    );

    // A POS base plan is in the prices its tills pull.
    await configChanged(tx);

    return created;
  });

/** Replaces the plan with `plan`: a date or list left out is cleared. */
const update = writes(manage)
  .route({
    summary: 'Replace a pricing plan with the one given; a date or list left out is cleared',
  })
  .input(z.object({ id: Id, plan: PlanInput }))
  .output(PlanRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const updated = one(
      await tx
        .update(pricingPlans)
        .set({ ...(await planValues(tx, input.plan)), updatedBy: member.userId })
        .where(eq(pricingPlans.id, input.id))
        .returning(columns),
    );

    await configChanged(tx);

    return updated;
  });

/** Removes the plan with its fixed prices. */
const remove = writes(manage)
  .route({ summary: 'Delete a pricing plan with its fixed prices; cannot be undone' })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx } }) => {
    const removed = one(
      await tx
        .delete(pricingPlans)
        .where(eq(pricingPlans.id, input.id))
        .returning({ id: pricingPlans.id }),
    );

    await configChanged(tx);

    return removed;
  });

/** What the plans give a purchase, line by line, and why. */
const check = readsCore(view)
  .route({
    summary: 'Price a purchase with the active pricing plans, line by line, and say why',
  })
  .input(CheckInput)
  .output(z.array(LinePricingRow))
  .handler(async ({ input, context: { member } }) =>
    checkPricing(member.orgId, { ...input, currency: await orgCurrency(member.orgId) }),
  );

/** A sale priced with the plan as it is being edited, as if saved and active; nothing is kept. */
const preview = readsCore(view)
  .route({
    summary: 'Price a sample sale with a draft pricing plan as if it were saved; nothing is kept',
  })
  .input(PreviewInput)
  .output(PreviewRow)
  .handler(({ input, context: { member } }) => previewSale(member, input));

/** The POS a plan being edited prices at; null for a member who may not see POS. */
const reach = reads(view)
  .route({
    summary: "List the POS a pricing plan's places would price at; null if you can't see POS",
  })
  .input(ReachInput)
  .output(z.object({ pos: z.array(z.object({ id: z.string(), name: z.string() })).nullable() }))
  .handler(async ({ input, context: { tx, member } }) => ({
    pos: member.can(permission('pos.view')) ? await reachOf(tx, input) : null,
  }));

/** The plans that price at a POS: its branch and department, never a deal's pipeline. */
const atPos = reads(view)
  .route({ summary: 'List the pricing plans that price at a POS, active ones first, then by name' })
  .input(z.object({ posId: Id }))
  .output(z.array(PlanRow))
  .handler(async ({ input, context: { tx } }) => {
    const till = await posFor(tx, input.posId);

    return tx
      .select(columns)
      .from(pricingPlans)
      .where(
        and(
          or(isNull(pricingPlans.priority), ne(pricingPlans.priority, 'pipelineBase')),
          holdsAt(savedPlace, { branchId: till.branchId, departmentId: till.departmentId }),
        ),
      )
      .orderBy(
        sql`${pricingPlans.status} = 'active' desc`,
        asc(pricingPlans.name),
        asc(pricingPlans.id),
      );
  });

/**
 * The prices products show: public plans' discounts for anyone, pipeline base plans' where
 * their branch, department or pipeline is. Core keeps no discounts, so sales works them out.
 */
const discounts = readsCore(view)
  .route({
    summary: 'List plan discounts and prices for up to 100 products, with where each one applies',
  })
  .input(z.object({ productIds: Ids.min(1).max(100) }))
  .output(
    z.array(
      z.object({
        productId: z.string(),
        planId: z.string(),
        planName: z.string(),
        base: z.boolean(),
        price: z.number(),
        discount: z.number(),
        discountPercent: z.number(),
        branchIds: z.array(z.string()),
        departmentIds: z.array(z.string()),
        boardId: z.string().nullable(),
        pipelineId: z.string().nullable(),
        stageId: z.string().nullable(),
        conditions: z.array(z.string()),
      }),
    ),
  )
  .handler(({ input, context: { member } }) => productDiscounts(member.orgId, input.productIds));

export const planProcedures = {
  list,
  get,
  create,
  update,
  remove,
  check,
  preview,
  reach,
  atPos,
  productDiscounts: discounts,
};
