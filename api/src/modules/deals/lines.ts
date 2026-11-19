import { ORPCError } from '@orpc/server';
import { asc, eq, sql } from 'drizzle-orm';
import { z } from 'zod';
import { permission } from '#/core.ts';
import { type Tx, withOrg } from '#/db/client.ts';
import { dealLines } from '#/db/schema/deals.ts';
import { callsCore, writes } from '#/orpc.ts';
import { assertStageAllows } from '#/modules/pipelines/visibility.ts';
import { applyOrder, columnsOf, found, Id, Removed, Reorder, Reordered } from '#/modules/shared.ts';
import { repriceDeal } from '#/modules/pricing/deals.ts';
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

/** A plan's free product follows the deal's other lines: it is never changed by hand. */
const notBonus = <T extends { bonus: boolean }>(line: T) => {
  if (line.bonus) {
    throw new ORPCError('BAD_REQUEST', {
      message: "A pricing plan gives this product: it follows the deal's other lines",
    });
  }

  return line;
};

/** Adds products or typed-in lines to a deal; returns the deal's lines. */
const add = callsCore(manage)
  .input(z.object({ dealId: Id, lines: z.array(LineInput).min(1).max(200) }))
  .output(z.array(DealLine))
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { deal, pipeline } = await withOrg(member.orgId, (tx) =>
      dealFor(tx, member, input.dealId),
    );

    const prepared = await prepareLines(member.orgId, pipeline, input.lines, deal.currency);

    await inOrg(async (tx, afterCommit) => {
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
    });

    await repriceDeal(member.orgId, deal.id);
    await restateDealCouponQuietly(member.orgId, deal.id);
    await restateDealPointsQuietly(member.orgId, deal.id, { createdBy: member.userId });

    return withOrg(member.orgId, (tx) => linesOf(tx, deal.id));
  });

/** Replaces a line with `line`, re-reading its product from core. */
const update = callsCore(manage)
  .input(z.object({ id: Id, line: LineInput }))
  .output(DealLine)
  .handler(async ({ input, context: { member, inOrg } }) => {
    const { dealId } = await withOrg(member.orgId, async (tx) =>
      notBonus(
        one(
          await tx
            .select({ dealId: dealLines.dealId, bonus: dealLines.bonus })
            .from(dealLines)
            .where(eq(dealLines.id, input.id)),
        ),
      ),
    );

    const { deal, pipeline } = await withOrg(member.orgId, (tx) => dealFor(tx, member, dealId));
    const [prepared] = await prepareLines(member.orgId, pipeline, [input.line], deal.currency);

    await inOrg(async (tx) => {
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
    });

    await repriceDeal(member.orgId, dealId);
    await restateDealCouponQuietly(member.orgId, dealId);
    await restateDealPointsQuietly(member.orgId, dealId, { createdBy: member.userId });

    return withOrg(member.orgId, async (tx) =>
      one(await tx.select(columns).from(dealLines).where(eq(dealLines.id, input.id))),
    );
  });

const remove = writes(manage)
  .input(z.object({ id: Id }))
  .output(Removed)
  .handler(async ({ input, context: { tx, member, afterCommit } }) => {
    const { dealId } = notBonus(
      one(
        await tx
          .select({ dealId: dealLines.dealId, bonus: dealLines.bonus })
          .from(dealLines)
          .where(eq(dealLines.id, input.id)),
      ),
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
    afterCommit(async () => {
      await repriceDeal(member.orgId, dealId);
      await restateDealCouponQuietly(member.orgId, dealId);
      await restateDealPointsQuietly(member.orgId, dealId, { createdBy: member.userId });
    });

    return { id: input.id };
  });

const reorder = writes(manage)
  .input(Reorder)
  .output(Reordered)
  .handler(({ input, context: { tx } }) => applyOrder(tx, dealLines, input.ids));

export const lineProcedures = { add, update, remove, reorder };
