import { ORPCError } from '@orpc/server';
import { asc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { uniqueViolation } from '#/db/client.ts';
import { ebarimtProductGroups, ebarimtProductRules } from '#/db/schema/ebarimt.ts';
import { assertStages } from '#/modules/pipelines/pipelines.service.ts';
import { configChanged } from '#/modules/pos/client/revision.ts';
import { reads, writes } from '#/orpc.ts';
import { columnsOf, found, Id, Removed } from '#/modules/shared.ts';
import { GroupRow, ProductGroup, ProductRule, RuleRow } from './schemas.ts';

const view = permission('ebarimt.view');
const manage = permission('ebarimt.manage');
const ruleColumns = columnsOf(ebarimtProductRules);
const groupColumns = columnsOf(ebarimtProductGroups);
const oneRule = found('product rule');
const oneGroup = found('product group');

// Every till taxes its receipts by these rules and groups, so each change reaches them all.

/** A rule's columns: a `vat` rule keeps no percent, a `ctax` rule no tax type or code. */
const ruleFields = (rule: z.infer<typeof ProductRule>) =>
  rule.kind === 'vat'
    ? { ...rule, taxPercent: null, taxCode: rule.taxCode ?? null }
    : { ...rule, taxType: null, taxCode: null };

const listRules = reads(view)
  .route({ summary: 'List eBarimt product tax rules (VAT and city tax), oldest first' })
  .output(z.array(RuleRow))
  .handler(({ context: { tx } }) =>
    tx.select(ruleColumns).from(ebarimtProductRules).orderBy(asc(ebarimtProductRules.createdAt)),
  );

const createRule = writes(manage)
  .route({
    summary: 'Create an eBarimt tax rule: VAT type or city tax percent for products or categories',
  })
  .input(ProductRule)
  .output(RuleRow)
  .handler(async ({ input, context: { tx, member } }) => {
    await assertStages(tx, input.stageIds);

    const created = oneRule(
      await tx
        .insert(ebarimtProductRules)
        .values({ ...ruleFields(input), orgId: member.orgId, createdBy: member.userId })
        .returning(ruleColumns),
    );

    await configChanged(tx);

    return created;
  });

const updateRule = writes(manage)
  .route({ summary: 'Replace an eBarimt product tax rule with the one given' })
  .input(z.object({ id: Id, rule: ProductRule }))
  .output(RuleRow)
  .handler(async ({ input, context: { tx } }) => {
    await assertStages(tx, input.rule.stageIds);

    const updated = oneRule(
      await tx
        .update(ebarimtProductRules)
        .set(ruleFields(input.rule))
        .where(eq(ebarimtProductRules.id, input.id))
        .returning(ruleColumns),
    );

    await configChanged(tx);

    return updated;
  });

const removeRule = writes(manage)
  .route({ summary: 'Delete an eBarimt product tax rule' })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx } }) => {
    const removed = oneRule(
      await tx
        .delete(ebarimtProductRules)
        .where(eq(ebarimtProductRules.id, input.id))
        .returning({ id: ebarimtProductRules.id }),
    );

    await configChanged(tx);

    return removed;
  });

const mainTaken = (error: unknown): never => {
  if (uniqueViolation(error) === 'sales_ebarimt_product_groups_org_main_key') {
    throw new ORPCError('CONFLICT', { message: 'The main product is in another group already' });
  }

  throw error;
};

const listGroups = reads(view)
  .route({
    summary: 'List eBarimt product groups (a main and a sub product sold as one line), in order',
  })
  .output(z.array(GroupRow))
  .handler(({ context: { tx } }) =>
    tx.select(groupColumns).from(ebarimtProductGroups).orderBy(asc(ebarimtProductGroups.order)),
  );

const createGroup = writes(manage)
  .route({
    summary: 'Create an eBarimt product group: a main and a sub product sold as one receipt line',
  })
  .input(ProductGroup)
  .output(GroupRow)
  .handler(async ({ input, context: { tx, member } }) => {
    const created = oneGroup(
      await tx
        .insert(ebarimtProductGroups)
        .values({ ...input, orgId: member.orgId, createdBy: member.userId })
        .returning(groupColumns)
        .catch(mainTaken),
    );

    await configChanged(tx);

    return created;
  });

const updateGroup = writes(manage)
  .route({ summary: 'Replace an eBarimt product group with the one given' })
  .input(z.object({ id: Id, group: ProductGroup }))
  .output(GroupRow)
  .handler(async ({ input, context: { tx } }) => {
    const updated = oneGroup(
      await tx
        .update(ebarimtProductGroups)
        .set(input.group)
        .where(eq(ebarimtProductGroups.id, input.id))
        .returning(groupColumns)
        .catch(mainTaken),
    );

    await configChanged(tx);

    return updated;
  });

const removeGroup = writes(manage)
  .route({ summary: 'Delete an eBarimt product group' })
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx } }) => {
    const removed = oneGroup(
      await tx
        .delete(ebarimtProductGroups)
        .where(eq(ebarimtProductGroups.id, input.id))
        .returning({ id: ebarimtProductGroups.id }),
    );

    await configChanged(tx);

    return removed;
  });

/** Product rules decide a line's VAT and city tax; groups sell two products as one line. */
export const ruleProcedures = {
  list: listRules,
  create: createRule,
  update: updateRule,
  remove: removeRule,
};

export const groupProcedures = {
  list: listGroups,
  create: createGroup,
  update: updateGroup,
  remove: removeGroup,
};
