import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { eq, sql } from 'drizzle-orm';
import type { z } from 'zod';
import type { Tx } from '#/db/client.ts';
import type { FollowUp } from '#/orpc.ts';
import { checklistItems, checklists, dealLines, deals } from '#/db/schema/deals.ts';
import { queueDealReceipt } from '#/modules/ebarimt/deal-receipts.ts';
import { queueDealErkhet } from '#/modules/erkhet/hooks.ts';
import { convertLeadsQuietly, queueLeadConversion } from '#/modules/leads/convert.ts';
import { redeemDealCoupon } from '#/modules/loyalty/coupons/deals.ts';
import { restateDealVouchersQuietly } from '#/modules/loyalty/vouchers/dealRestate.ts';
import { moveDealVouchers } from '#/modules/loyalty/vouchers/dealSettle.ts';
import { queueRestate } from '#/modules/loyalty/scores/jobs.ts';
import { paymentProgram } from '#/modules/loyalty/scores/pointPayments.ts';
import { applyPlaces } from '#/modules/places/apply.ts';
import { assertStageAllows, assertStageExit, stageFor } from '#/modules/pipelines/visibility.ts';
import { publishCopied, publishStageEntry } from './activity.ts';
import { applyDefaultTick, dealColumns, dealFor } from './deals.service.ts';
import { followLines } from './follow-lines.ts';
import { refreshTotals, withoutOffers } from './lines.service.ts';
import { keepRates, ratesOf } from './rates.service.ts';
import { found } from '#/modules/shared.ts';
import { nextNumber } from './numbering.ts';
import { onlineTypes } from './payments.ts';
import { lastOrder, placeDeal } from './ranking.ts';
import type { MoveDeal } from './schemas.ts';
import { recordStageEntry } from './stage-history.ts';

/** A deal entering a won stage makes its leads customers, once it commits. */
export const convertWhenWon = async (
  tx: Tx,
  orgId: string,
  dealId: string,
  stage: { probability: string },
  afterCommit: (work: FollowUp) => void,
) => {
  if (stage.probability !== 'won') return;

  const source = { kind: 'deal' as const, id: dealId };

  await queueLeadConversion(tx, source);
  afterCommit(() => convertLeadsQuietly(orgId, source));
};

/**
 * Moves a deal to `stageId`, just before `beforeId` or last without it. Entering another
 * stage publishes moved, won or lost, splits and places its lines when the stage has product
 * places (and prices them again), issues or returns eBarimt receipts when the stage is set up
 * for it, and settles the deal's coupon and vouchers as it is won, lost or reopened.
 */
export const moveDeal = async (
  tx: Tx,
  member: PluginMember,
  input: z.output<typeof MoveDeal>,
  afterCommit: (work: FollowUp) => void,
) => {
  const { deal, stage: from } = await dealFor(tx, member, input.id);
  const { stage: to } = await stageFor(tx, member, input.stageId);
  const changesStage = from.id !== to.id;

  if (changesStage) {
    assertStageExit(member, from);
    assertStageAllows(member, to.canMoveMemberIds, 'move deals into');
  }

  const [moved] = await tx
    .update(deals)
    .set({
      stageId: to.id,
      order: await placeDeal(tx, to.id, deal.id, input.beforeId),
      ...(changesStage && { stageChangedAt: sql`clock_timestamp()` }),
      updatedBy: member.userId,
    })
    .where(eq(deals.id, deal.id))
    .returning();

  if (!moved) throw new ORPCError('INTERNAL_SERVER_ERROR');

  if (changesStage) {
    await recordStageEntry(tx, member, moved, from, to);
    await applyDefaultTick(tx, moved.id, to);

    // Placed lines are priced where they now sell, before the receipt reads them.
    if (await applyPlaces(tx, moved)) {
      afterCommit(() => followLines(member.orgId, moved.id, member));
    }

    await publishStageEntry(tx, member, moved, from, to);
    await queueDealReceipt(tx, member, moved, afterCommit);
    await queueDealErkhet(tx, member, moved, afterCommit, 'moved');
    await convertWhenWon(tx, member.orgId, moved.id, to, afterCommit);
    await redeemDealCoupon(tx, moved, to);
    await moveDealVouchers(tx, moved, { from, to, by: member }, afterCommit);
  }

  return found('deal')(await tx.select(dealColumns).from(deals).where(eq(deals.id, moved.id)));
};

/**
 * A copy in the same stage with its lines and checklists, numbered anew. It starts with no
 * coupon or vouchers; once it commits, its customer's bonus vouchers give their free units.
 */
export const copyDeal = async (
  tx: Tx,
  member: PluginMember,
  id: string,
  afterCommit: (work: FollowUp) => void,
) => {
  const { deal, stage, pipeline } = await dealFor(tx, member, id);
  // A copy is a new sale: it doesn't pay with the original's points or invoices.
  const online = onlineTypes(pipeline.paymentTypes);

  const {
    id: _id,
    number: _number,
    createdAt: _createdAt,
    updatedAt: _updatedAt,
    stageChangedAt: _stageChangedAt,
    archivedAt: _archivedAt,
    ...fields
  } = deal;

  const [copy] = await tx
    .insert(deals)
    .values({
      ...fields,
      name: `${deal.name} copy`,
      // Made where the original stands now, as its stage history says.
      initialStageId: stage.id,
      payments: Object.fromEntries(
        Object.entries(deal.payments).filter(
          ([type]) => !paymentProgram(type) && !online.has(type),
        ),
      ),
      number: await nextNumber(tx, pipeline.id),
      order: await lastOrder(tx, deal.stageId),
      createdBy: member.userId,
      updatedBy: null,
      watcherIds: [member.userId],
    })
    .returning(dealColumns);

  if (!copy) throw new ORPCError('INTERNAL_SERVER_ERROR');

  await recordStageEntry(tx, member, copy, null, stage);

  // Its lines and payments in other currencies keep the original's rates.
  await keepRates(tx, member, copy.id, await ratesOf(tx, deal.id));

  // A copy is a new sale: it starts with no coupon or vouchers, so none of their discounts.
  const lines = withoutOffers(
    await tx.select().from(dealLines).where(eq(dealLines.dealId, deal.id)),
  );

  if (lines.length) {
    await tx.insert(dealLines).values(
      lines.map(({ id: _lineId, createdAt: _c, updatedAt: _u, ...line }) => ({
        ...line,
        dealId: copy.id,
      })),
    );
    await refreshTotals(tx, copy.id);
    afterCommit(() => restateDealVouchersQuietly(member.orgId, copy.id, member));
  }

  const lists = await tx.select().from(checklists).where(eq(checklists.dealId, deal.id));

  await Promise.all(
    lists.map(async ({ id: listId, createdAt: _c, ...list }) => {
      const [[newList], items] = await Promise.all([
        tx
          .insert(checklists)
          .values({ ...list, dealId: copy.id, createdBy: member.userId })
          .returning({ id: checklists.id }),
        tx.select().from(checklistItems).where(eq(checklistItems.checklistId, listId)),
      ]);

      if (newList && items.length) {
        await tx.insert(checklistItems).values(
          items.map(({ id: _itemId, createdAt: _ic, ...item }) => ({
            ...item,
            checklistId: newList.id,
            createdBy: member.userId,
          })),
        );
      }
    }),
  );

  await publishCopied(tx, member, deal, copy);
  // Where it stands may earn: its own points follow in a job, as a new deal's do.
  await queueRestate(tx, member.orgId, { targetType: 'deal', targetId: copy.id });

  return copy;
};
