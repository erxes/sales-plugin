import type { PluginMember } from '@erxes/plugin-sdk';
import { and, asc, desc, eq, ilike, inArray, isNotNull, isNull, or, sql } from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { visibleDeals } from '#/modules/pipelines/visibility.ts';
import { type FilterFields, filterSql } from '#/modules/listFilter.ts';
import { escapeLike } from '#/modules/shared.ts';
import { subteams } from '#/modules/teams/teams.service.ts';
import { dealColumns } from './deals.service.ts';
import type { DealFilters } from './schemas.ts';

/** What the deals' filter bar narrows by: `subject.<column>` as the UI's fields name them. */
const dealFilterFields: FilterFields = {
  'subject.name': { column: deals.name, type: 'text' },
  'subject.number': { column: deals.number, type: 'text' },
  'subject.stageId': { column: deals.stageId, type: 'select' },
  'subject.priority': { column: deals.priority, type: 'select' },
  'subject.labelIds': { column: deals.labelIds, type: 'select', array: true },
  'subject.assignedUserIds': { column: deals.assignedUserIds, type: 'member', array: true },
  'subject.watcherIds': { column: deals.watcherIds, type: 'member', array: true },
  'subject.createdBy': { column: deals.createdBy, type: 'member' },
  'subject.departmentIds': {
    column: deals.departmentIds,
    type: 'select',
    array: true,
    widen: subteams,
  },
  'subject.branchIds': { column: deals.branchIds, type: 'select', array: true, widen: subteams },
  'subject.totalAmount': { column: deals.totalAmount, type: 'number' },
  'subject.startDate': { column: deals.startDate, type: 'date' },
  'subject.closeDate': { column: deals.closeDate, type: 'date' },
  'subject.createdAt': { column: deals.createdAt, type: 'date' },
  'subject.isComplete': { column: deals.isComplete, type: 'boolean' },
};

/** Deals of the customers or of the companies. */
const ofContacts = ({ customerIds, companyIds }: DealFilters) =>
  customerIds?.length || companyIds?.length
    ? or(
        customerIds?.length ? inArray(deals.customerId, customerIds) : undefined,
        companyIds?.length ? inArray(deals.companyId, companyIds) : undefined,
      )
    : undefined;

/** The filters as one condition; join `stages` and `pipelines` to use it. */
export const dealConditions = (member: PluginMember, filters: DealFilters) => {
  const search = filters.search ? `%${escapeLike(filters.search)}%` : undefined;

  return and(
    visibleDeals(member),
    filters.archived ? isNotNull(deals.archivedAt) : isNull(deals.archivedAt),
    filters.pipelineId ? eq(stages.pipelineId, filters.pipelineId) : undefined,
    filters.stageId ? eq(deals.stageId, filters.stageId) : undefined,
    search ? or(ilike(deals.name, search), ilike(deals.number, search)) : undefined,
    ofContacts(filters),
    filters.filter ? filterSql(filters.filter, dealFilterFields, member.userId) : undefined,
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
