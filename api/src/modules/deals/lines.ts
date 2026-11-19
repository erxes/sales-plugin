import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { dealLines } from '#/db/schema/deals.ts';
import { callsCore, writes } from '#/orpc.ts';
import { assertStageAllows } from '#/modules/pipelines/visibility.ts';
import { applyOrder, columnsOf, found, Id, Removed, Reorder, Reordered } from '#/modules/shared.ts';
import { assertTeamRefs } from '#/modules/teams/teams.service.ts';
import { restateDealCouponQuietly } from '#/modules/loyalty/coupons/deals.ts';
import { restateDealPointsQuietly } from '#/modules/loyalty/scores/selling.ts';
import { publishLines } from './activity.ts';
import { useProducts } from './catalog.ts';
import { dealFor } from './deals.service.ts';
import { lockDeal, refreshTotals } from './lines.service.ts';
import { prepareLines } from './prepare.ts';
import { DealLine, LineInput } from './schemas.ts';

const columns = columnsOf(dealLines);
const one = found('line');
const manage = permission('deal.manage');

const linesOf = (tx: Tx, dealId: string) =>
  tx
    .select(columns)
    .from(dealLines)
    .where(eq(dealLines.dealId, dealId))
    .orderBy(asc(dealLines.order), asc(dealLines.createdAt));

/** Adds products or typed-in lines to a deal; returns the deal's lines. */
const add = callsCore(manage)
  .input(z.object({ dealId: Id, lines: z.array(LineInput).min(1).max(200) }))
  .output(z.array(DealLine))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { deal, pipeline } = await withOrg(member.orgId, (tx) =>
      dealFor(tx, member, input.dealId),
    );

    const prepared = await prepareLines(member.orgId, pipeline, input.lines, deal.currency);

    return inOrg(async (tx, afterCommit) => {
      const { stage } = await dealFor(tx, member, input.dealId);

      assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');
      await assertTeamRefs(tx, ...prepared);
      await lockDeal(tx, deal.id);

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
      await publishLines(tx, member, deal, 'added', inserted);

      const productIds = prepared.flatMap((line) => (line.productId ? [line.productId] : []));

      if (productIds.length) afterCommit(() => useProducts(member.orgId, productIds));

      afterCommit(() => restateDealCouponQuietly(member.orgId, deal.id));
      afterCommit(() =>
        restateDealPointsQuietly(member.orgId, deal.id, { createdBy: member.userId }),
      );

      return linesOf(tx, deal.id);
    });
  });

/** Replaces a line with `line`, re-reading its product from core. */
const update = callsCore(manage)
  .input(z.object({ id: Id, line: LineInput }))
  .output(DealLine)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { dealId } = await withOrg(member.orgId, async (tx) =>
      one(
        await tx
          .select({ dealId: dealLines.dealId })
          .from(dealLines)
          .where(eq(dealLines.id, input.id)),
      ),
    );

    const { deal, pipeline } = await withOrg(member.orgId, (tx) => dealFor(tx, member, dealId));
    const [prepared] = await prepareLines(member.orgId, pipeline, [input.line], deal.currency);

    return inOrg(async (tx, afterCommit) => {
      const { deal: current, stage } = await dealFor(tx, member, dealId);

      assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');
      await assertTeamRefs(tx, input.line);
      // The deal before its lines, as a move takes them: two changes never wait on each other.
      await lockDeal(tx, dealId);

      const line = one(
        await tx
          .update(dealLines)
          .set({ ...prepared })
          .where(eq(dealLines.id, input.id))
          .returning(columns),
      );

      await refreshTotals(tx, dealId);
      await publishLines(tx, member, current, 'changed', [line]);
      afterCommit(() => restateDealCouponQuietly(member.orgId, dealId));
      afterCommit(() =>
        restateDealPointsQuietly(member.orgId, dealId, { createdBy: member.userId }),
      );

      return line;
    });
  });

const remove = writes(manage)
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member, afterCommit } }) => {
    const { dealId } = one(
      await tx
        .select({ dealId: dealLines.dealId })
        .from(dealLines)
        .where(eq(dealLines.id, input.id)),
    );

    const { deal, stage } = await dealFor(tx, member, dealId);

    assertStageAllows(member, stage.canEditMemberIds, 'edit deals in');
    await lockDeal(tx, dealId);

    const removed = await tx
      .delete(dealLines)
      .where(eq(dealLines.id, input.id))
      .returning({ id: dealLines.id, name: dealLines.name });

    await refreshTotals(tx, dealId);
    await publishLines(tx, member, deal, 'removed', removed);
    afterCommit(() => restateDealCouponQuietly(member.orgId, dealId));
    afterCommit(() => restateDealPointsQuietly(member.orgId, dealId, { createdBy: member.userId }));

    return { id: input.id };
  });

const reorder = writes(manage)
  .input(Reorder)
  .output(Reordered)
  .handler(({ input, context: { tx } }) => applyOrder(tx, dealLines, input.ids));

export const lineProcedures = { add, update, remove, reorder };
