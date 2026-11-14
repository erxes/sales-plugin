import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, sql } from 'drizzle-orm';
import { EVENTS } from '#/core.ts';
import type { Tx } from '#/db/client.ts';
import { publishEvent, subjectOf } from '#/db/core-functions.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { visibleDeals } from '#/modules/pipelines/visibility.ts';
import { columnsOf, notFound } from '#/modules/shared.ts';
import { refreshTotals } from './lines.service.ts';

export const dealColumns = columnsOf(deals);

type Deal = typeof deals.$inferSelect;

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

/** Places the deal last in the stage. */
export const lastOrder = async (tx: Tx, stageId: string) => {
  const [row] = await tx
    .select({ order: sql<number>`coalesce(max(${deals.order}), 0) + 1` })
    .from(deals)
    .where(eq(deals.stageId, stageId));

  return row?.order ?? 1;
};

const OUTCOME = { won: EVENTS.dealWon, lost: EVENTS.dealLost } as const;

/** Events for a deal entering a stage: moved, and won or lost when the stage says so. */
export const publishStageEntry = async (
  tx: Tx,
  member: PluginMember,
  deal: Deal,
  from: Stage | null,
  to: Stage,
) => {
  const payload = {
    dealId: deal.id,
    name: deal.name,
    fromStageId: from?.id ?? null,
    stageId: to.id,
    pipelineId: to.pipelineId,
    probability: to.probability,
    totalAmount: deal.totalAmount,
    currency: deal.currency,
  };

  const common = {
    payload,
    ...subjectOf(deal),
    actorUserId: member.userId,
    entityType: 'deal',
    entityId: deal.id,
    link: `/sales/deals?deal=${deal.id}`,
  };

  const watchers = deal.watcherIds.filter((id) => id !== member.userId);

  if (from) {
    await publishEvent(tx, {
      ...common,
      type: EVENTS.dealMoved,
      summary: `${deal.name} moved from ${from.name} to ${to.name}`,
      notify: { userIds: watchers, title: `${deal.name} moved to ${to.name}` },
    });
  }

  if (to.probability === 'won' || to.probability === 'lost') {
    await publishEvent(tx, {
      ...common,
      type: OUTCOME[to.probability],
      summary: `${deal.name} ${to.probability}`,
      dedupeKey: `${deal.id}:${to.probability}:${deal.stageChangedAt.toISOString()}`,
    });
  }
};

/** A stage with "default tick" marks every line used when a deal enters it. */
export const applyDefaultTick = async (tx: Tx, dealId: string, stage: Stage) => {
  if (!stage.defaultTick) return;

  await tx.update(dealLines).set({ used: true }).where(eq(dealLines.dealId, dealId));
  await refreshTotals(tx, dealId);
};

/** Tells newly assigned members, other than the one assigning. */
export const notifyAssigned = async (
  tx: Tx,
  member: PluginMember,
  deal: Pick<Deal, 'id' | 'name' | 'assignedUserIds'>,
  before: string[],
) => {
  const added = deal.assignedUserIds.filter((id) => !before.includes(id) && id !== member.userId);

  if (!added.length) return;

  await publishEvent(tx, {
    type: EVENTS.dealAssigned,
    payload: { dealId: deal.id, name: deal.name, userIds: added },
    actorUserId: member.userId,
    entityType: 'deal',
    entityId: deal.id,
    notify: {
      userIds: added,
      title: `You were assigned ${deal.name}`,
      link: `/sales/deals?deal=${deal.id}`,
    },
  });
};
