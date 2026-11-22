import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, eq, isNotNull } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { visibleDeals } from '#/modules/pipelines/visibility.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import { refreshTotals } from './lines.service.ts';

export const dealColumns = columnsOf(deals);

type Stage = typeof stages.$inferSelect;

/** The deal with its stage and pipeline, if the member can see it. */
export const dealFor = async (tx: Tx, member: PluginMember, id: string) => {
  const [row] = await tx
    .select({ deal: deals, stage: stages, pipeline: pipelines })
    .from(deals)
    .innerJoin(stages, eq(stages.id, deals.stageId))
    .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
    .where(and(eq(deals.id, id), visibleDeals(member)));

  if (!row) throw notFound('deal');

  return row;
};

/** Who on the deal may hold a coupon or voucher given to them: its customer and its company. */
export const dealHolders = (deal: { customerId: string | null; companyId: string | null }) => [
  ...(deal.customerId ? [{ ownerType: 'customer' as const, ownerId: deal.customerId }] : []),
  ...(deal.companyId ? [{ ownerType: 'company' as const, ownerId: deal.companyId }] : []),
];

/** A stage with "default tick" marks every line used when a deal enters it. */
export const applyDefaultTick = async (tx: Tx, dealId: string, stage: Stage) => {
  if (!stage.defaultTick) return;

  await tx.update(dealLines).set({ used: true }).where(eq(dealLines.dealId, dealId));
  await refreshTotals(tx, dealId);
};

/** A member assigned to one of the deal's lines stays assigned to the deal. */
export const assertLineAssignees = async (tx: Tx, dealId: string, assignedUserIds: string[]) => {
  const rows = await tx
    .selectDistinct({ userId: dealLines.assignedUserId })
    .from(dealLines)
    .where(and(eq(dealLines.dealId, dealId), isNotNull(dealLines.assignedUserId)));

  if (rows.some(({ userId }) => userId && !assignedUserIds.includes(userId))) {
    throw new ORPCError('BAD_REQUEST', {
      message: 'A member assigned to a product on the deal stays assigned to the deal',
    });
  }
};
