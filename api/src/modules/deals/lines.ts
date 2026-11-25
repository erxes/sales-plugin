import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, inArray, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { callsCore, readsCore, writes } from '#/orpc.ts';
import { assertStageAllows } from '#/modules/pipelines/visibility.ts';
import { applyOrder, columnsOf, found, Id, Ids, Reorder, Reordered } from '#/modules/shared.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';
import { publishAssignees, publishLines } from './activity.ts';
import { useProducts } from './catalog.ts';
import { dealFor } from './deals.service.ts';
import { followLines } from './follow-lines.ts';
import { LineProducts, LineProductsQuery, lineProducts } from './line-products.ts';
import { linesOf, lockDeal, refreshTotals } from './lines.service.ts';
import { type LinePlace, prepareLines } from './prepare.ts';
import { ratesToTake } from './rates.ts';
import { keepRates } from './rates.service.ts';
import { DealLine, LineInput } from './schemas.ts';

const columns = columnsOf(dealLines);

/** Where the deal's lines sell: its pipeline, branch and department. */
const placeOf = (
  deal: { branchIds: string[]; departmentIds: string[] },
  pipeline: LinePlace['pipeline'],
): LinePlace => ({ pipeline, branchId: deal.branchIds[0], departmentId: deal.departmentIds[0] });

const one = found('line');
const manage = permission('deal.manage');
const view = permission('deal.view');

/** A plan's free product follows the deal's other lines: it is never changed by hand. */
const notBonus = <T extends { bonus: boolean }>(line: T) => {
  if (line.bonus) {
    throw new ORPCError('BAD_REQUEST', {
      message: "A pricing plan gives this product: it follows the deal's other lines",
    });
  }

  return line;
};

/** A member assigned to one of the deal's lines is assigned to the deal too. */
const assignLineMembers = async (
  tx: Tx,
  member: PluginMember,
  deal: { id: string; name: string; assignedUserIds: string[] },
  lines: { assignedUserId: string | null }[],
) => {
  const missing = [
    ...new Set(lines.flatMap((line) => (line.assignedUserId ? [line.assignedUserId] : []))),
  ].filter((userId) => !deal.assignedUserIds.includes(userId));

  if (!missing.length) return;

  const assignedUserIds = [...deal.assignedUserIds, ...missing];

  await tx.update(deals).set({ assignedUserIds }).where(eq(deals.id, deal.id));
  await publishAssignees(tx, member, { ...deal, assignedUserIds }, deal.assignedUserIds);
};

/** Adds products or typed-in lines to a deal; returns the deal's lines. */
const add = callsCore(manage)
  .route({
    summary: 'Add product or typed-in lines to a deal (prices in smallest unit); returns its lines',
  })
  .input(z.object({ dealId: Id, lines: z.array(LineInput).min(1).max(200) }))
  .output(z.array(DealLine))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { deal, pipeline } = await withOrg(member.orgId, (tx) =>
      dealFor(tx, member, input.dealId),
    );

    const prepared = await prepareLines(
      member,
      placeOf(deal, pipeline),
      input.lines,
      deal.currency,
    );

    const rates = await ratesToTake(
      member.orgId,
      deal,
      prepared.map((line) => line.currency),
    );

    await inOrg(async (tx, afterCommit) => {
      await lockDeal(tx, deal.id);

      const { deal: current, stage } = await dealFor(tx, member, input.dealId);

      assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');
      await assertTeamRefs(tx, ...prepared);
      await keepRates(tx, member, deal.id, rates);

      const [last] = await tx
        .select({ order: sql<number>`coalesce(max(${dealLines.order}), -1)` })
        .from(dealLines)
        .where(eq(dealLines.dealId, deal.id));

      const start = (last?.order ?? -1) + 1;

      const inserted = await tx
        .insert(dealLines)
        .values(
          prepared.map((line, index) => ({
            ...line,
            order: start + index,
            orgId: member.orgId,
            dealId: deal.id,
          })),
        )
        .returning({ id: dealLines.id, name: dealLines.name });

      await refreshTotals(tx, deal.id);
      await publishLines(tx, member, current, 'added', inserted);
      await assignLineMembers(tx, member, current, prepared);

      const productIds = prepared.flatMap((line) => (line.productId ? [line.productId] : []));

      if (productIds.length) afterCommit(() => useProducts(member.orgId, productIds));
    });

    await followLines(member.orgId, deal.id, member.userId);

    return withOrg(member.orgId, (tx) => linesOf(tx, deal.id));
  });

/**
 * Replaces a line with `line`, re-reading its product from core. A price of the member's own
 * needs `deal.change_prices`.
 */
const update = callsCore(manage)
  .route({
    summary: 'Replace a deal line and re-read its product from core; free plan lines are refused',
  })
  .input(z.object({ id: Id, line: LineInput }))
  .output(DealLine)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const saved = await withOrg(member.orgId, async (tx) =>
      notBonus(one(await tx.select(columns).from(dealLines).where(eq(dealLines.id, input.id)))),
    );

    const { deal, pipeline } = await withOrg(member.orgId, (tx) =>
      dealFor(tx, member, saved.dealId),
    );

    const [prepared] = await prepareLines(
      member,
      placeOf(deal, pipeline),
      [input.line],
      deal.currency,
      saved,
    );

    const rates = await ratesToTake(member.orgId, deal, prepared ? [prepared.currency] : []);

    await inOrg(async (tx) => {
      // The deal before its lines, as a move takes them: two changes never wait on each other.
      await lockDeal(tx, saved.dealId);

      const { deal: current, stage } = await dealFor(tx, member, saved.dealId);

      assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');
      await assertTeamRefs(tx, input.line);
      await keepRates(tx, member, deal.id, rates);

      const line = one(
        await tx
          .update(dealLines)
          .set({ ...prepared })
          .where(eq(dealLines.id, input.id))
          .returning(columns),
      );

      await refreshTotals(tx, saved.dealId);
      await publishLines(tx, member, current, 'changed', [line]);
      await assignLineMembers(tx, member, current, [line]);
    });

    await followLines(member.orgId, saved.dealId, member.userId);

    return withOrg(member.orgId, async (tx) =>
      one(await tx.select(columns).from(dealLines).where(eq(dealLines.id, input.id))),
    );
  });

/** Takes lines off a deal, one or many at once. */
const remove = writes(permission('deal.remove_products'))
  .route({ summary: 'Remove one or more lines from a deal and recount its totals' })
  .input(z.object({ dealId: Id, ids: Ids.min(1) }))
  .output(z.object({ removed: z.array(z.string()) }))
  .handler(async ({ input, context: { tx, member, afterCommit } }) => {
    await lockDeal(tx, input.dealId);

    const { deal, stage } = await dealFor(tx, member, input.dealId);

    assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');

    const lines = await tx
      .select({ bonus: dealLines.bonus })
      .from(dealLines)
      .where(and(eq(dealLines.dealId, deal.id), inArray(dealLines.id, input.ids)));

    for (const line of lines) notBonus(line);

    const removed = await tx
      .delete(dealLines)
      .where(and(eq(dealLines.dealId, deal.id), inArray(dealLines.id, input.ids)))
      .returning({ id: dealLines.id, name: dealLines.name });

    if (!removed.length) throw new ORPCError('NOT_FOUND', { message: 'No such line' });

    await refreshTotals(tx, deal.id);
    await publishLines(tx, member, deal, 'removed', removed);
    afterCommit(() => followLines(member.orgId, deal.id, member.userId));

    return { removed: removed.map((line) => line.id) };
  });

const reorder = writes(manage)
  .route({ summary: "Set the order of a deal's lines from a list of their ids" })
  .input(Reorder)
  .output(Reordered)
  .handler(({ input, context: { tx } }) => applyOrder(tx, dealLines, input.ids));

/**
 * Core's products the deal's lines can take, a page at a time: its pipeline's product rules
 * applied, as `add` applies them.
 */
const products = readsCore(view)
  .route({
    summary: "Search core's products a deal's lines may take under its pipeline's rules, paged",
  })
  .input(LineProductsQuery)
  .output(LineProducts)
  .handler(async ({ input: { dealId, ...query }, context: { member } }) => {
    const { deal, pipeline } = await withOrg(member.orgId, (tx) => dealFor(tx, member, dealId));

    return lineProducts(member.orgId, placeOf(deal, pipeline), query);
  });

export const lineProcedures = { add, update, remove, reorder, products };
