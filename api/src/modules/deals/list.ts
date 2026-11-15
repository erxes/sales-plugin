import type { PluginMember } from '@erxes/plugin-sdk';
import {
  and,
  arrayOverlaps,
  asc,
  desc,
  eq,
  gte,
  ilike,
  isNotNull,
  isNull,
  lt,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { dealLines, deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { visibleDeals } from '#/modules/pipelines/visibility.ts';
import { escapeLike } from '#/modules/shared.ts';
import { subteams } from '#/modules/teams/teams.service.ts';
import { dealColumns } from './deals.service.ts';
import type { DealFilters } from './schemas.ts';

/** The filters as one condition; join `stages` and `pipelines` to use it. */
export const dealConditions = (member: PluginMember, filters: DealFilters) => {
  const search = filters.search ? `%${escapeLike(filters.search)}%` : undefined;

  return and(
    visibleDeals(member),
    filters.archived ? isNotNull(deals.archivedAt) : isNull(deals.archivedAt),
    filters.pipelineId ? eq(stages.pipelineId, filters.pipelineId) : undefined,
    filters.stageId ? eq(deals.stageId, filters.stageId) : undefined,
    search ? or(ilike(deals.name, search), ilike(deals.number, search)) : undefined,
    filters.assignedUserIds?.length
      ? arrayOverlaps(deals.assignedUserIds, filters.assignedUserIds)
      : undefined,
    filters.unassigned ? sql`cardinality(${deals.assignedUserIds}) = 0` : undefined,
    filters.customerId ? eq(deals.customerId, filters.customerId) : undefined,
    filters.companyId ? eq(deals.companyId, filters.companyId) : undefined,
    filters.labelIds?.length ? arrayOverlaps(deals.labelIds, filters.labelIds) : undefined,
    filters.departmentIds?.length
      ? sql`${deals.departmentIds} && array${subteams(filters.departmentIds)}`
      : undefined,
    filters.branchIds?.length
      ? sql`${deals.branchIds} && array${subteams(filters.branchIds)}`
      : undefined,
    filters.priority ? eq(deals.priority, filters.priority) : undefined,
    filters.productId
      ? sql`exists (select 1 from ${dealLines} where ${dealLines.dealId} = ${deals.id} and ${dealLines.productId} = ${filters.productId})`
      : undefined,
    filters.closeFrom ? gte(deals.closeDate, filters.closeFrom) : undefined,
    filters.closeTo ? lte(deals.closeDate, filters.closeTo) : undefined,
    filters.createdFrom ? gte(deals.createdAt, filters.createdFrom) : undefined,
    filters.createdTo ? lte(deals.createdAt, filters.createdTo) : undefined,
    filters.overdue ? and(lt(deals.closeDate, new Date()), eq(deals.isComplete, false)) : undefined,
    filters.mine
      ? or(
          eq(deals.createdBy, member.userId),
          sql`${member.userId} = any(${deals.assignedUserIds})`,
          sql`${member.userId} = any(${deals.watcherIds})`,
        )
      : undefined,
  );
};

/**
 * One page of deals. In a stage they come in the board's order; otherwise
 * newest first. `nextCursor` is the id to pass for the next page.
 */
export const listDeals = async (
  tx: Tx,
  member: PluginMember,
  filters: DealFilters,
  page: { cursor?: string; limit: number },
) => {
  const inStage = Boolean(filters.stageId);

  const after = page.cursor
    ? inStage
      ? sql`(${deals.order}, ${deals.id}) > (select "order", id from ${deals} where id = ${page.cursor})`
      : sql`(${deals.createdAt}, ${deals.id}) < (select created_at, id from ${deals} where id = ${page.cursor})`
    : undefined;

  const rows = await tx
    .select({
      ...dealColumns,
      pipelineId: stages.pipelineId,
      stageName: stages.name,
      pipelineName: pipelines.name,
    })
    .from(deals)
    .innerJoin(stages, eq(stages.id, deals.stageId))
    .innerJoin(pipelines, eq(pipelines.id, stages.pipelineId))
    .where(and(dealConditions(member, filters), after))
    .orderBy(
      ...(inStage ? [asc(deals.order), asc(deals.id)] : [desc(deals.createdAt), desc(deals.id)]),
    )
    .limit(page.limit + 1);

  const items = rows.slice(0, page.limit);

  return {
    items,
    nextCursor: rows.length > page.limit ? (items.at(-1)?.id ?? null) : null,
  };
};
