import { escapeLike } from '@erxes/plugin-sdk/filter';
import type { PluginMember } from '@erxes/plugin-sdk';
import {
  and,
  asc,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  isNotNull,
  isNull,
  lte,
  or,
  sql,
} from 'drizzle-orm';
import type { Tx } from '#/db/client.ts';
import { deals } from '#/db/schema/deals.ts';
import { pipelines, stages } from '#/db/schema/pipelines.ts';
import { visibleDeals } from '#/modules/pipelines/visibility.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { dealColumns } from './deals.service.ts';
import type { DealFilters } from './schemas.ts';

/** What the deals' filter bar narrows by: `subject.<column>` as the UI's fields name them. */
const dealFilterFields: ListFields = {
  'subject.name': { expr: deals.name, type: 'text' },
  'subject.number': { expr: deals.number, type: 'text' },
  'subject.stageId': { expr: deals.stageId, type: 'select' },
  'subject.priority': { expr: deals.priority, type: 'select' },
  'subject.labelIds': { expr: deals.labelIds, type: 'select', array: true },
  'subject.assignedUserIds': { expr: deals.assignedUserIds, type: 'member', array: true },
  'subject.watcherIds': { expr: deals.watcherIds, type: 'member', array: true },
  'subject.createdBy': { expr: deals.createdBy, type: 'member' },
  'subject.departmentIds': {
    expr: deals.departmentIds,
    type: 'select',
    array: true,
    teams: true,
  },
  'subject.branchIds': { expr: deals.branchIds, type: 'select', array: true, teams: true },
  'subject.totalAmount': { expr: deals.totalAmount, type: 'number' },
  'subject.startDate': { expr: deals.startDate, type: 'date' },
  'subject.closeDate': { expr: deals.closeDate, type: 'date' },
  'subject.createdAt': { expr: deals.createdAt, type: 'date' },
  'subject.isComplete': { expr: deals.isComplete, type: 'boolean' },
};

/** Deals of the customers or of the companies. */
const ofContacts = ({ customerIds, companyIds }: DealFilters) =>
  customerIds?.length || companyIds?.length
    ? or(
        customerIds?.length ? inArray(deals.customerId, customerIds) : undefined,
        companyIds?.length ? inArray(deals.companyId, companyIds) : undefined,
      )
    : undefined;

/** Archived or not, as asked; both with `withArchived`. */
const archivedState = ({ archived, withArchived }: DealFilters) => {
  if (withArchived) return undefined;

  return archived ? isNotNull(deals.archivedAt) : isNull(deals.archivedAt);
};

/** The ranges on the deal's dates, each end alone or both. */
const dateRanges = (filters: DealFilters) =>
  and(
    filters.closeFrom ? gte(deals.closeDate, filters.closeFrom) : undefined,
    filters.closeTo ? lte(deals.closeDate, filters.closeTo) : undefined,
    filters.createdFrom ? gte(deals.createdAt, filters.createdFrom) : undefined,
    filters.createdTo ? lte(deals.createdAt, filters.createdTo) : undefined,
    filters.stageChangedFrom ? gte(deals.stageChangedAt, filters.stageChangedFrom) : undefined,
    filters.stageChangedTo ? lte(deals.stageChangedAt, filters.stageChangedTo) : undefined,
  );

/** The filters as one condition; join `stages` and `pipelines` to use it. */
export const dealConditions = (member: PluginMember, filters: DealFilters) => {
  const search = filters.search ? `%${escapeLike(filters.search)}%` : undefined;

  return and(
    visibleDeals(member),
    archivedState(filters),
    filters.createdBy?.length ? inArray(deals.createdBy, filters.createdBy) : undefined,
    filters.number ? ilike(deals.number, `%${escapeLike(filters.number)}%`) : undefined,
    dateRanges(filters),
    filters.pipelineId ? eq(stages.pipelineId, filters.pipelineId) : undefined,
    filters.stageId ? eq(deals.stageId, filters.stageId) : undefined,
    search ? or(ilike(deals.name, search), ilike(deals.number, search)) : undefined,
    ofContacts(filters),
    compileListFilter(dealFilterFields, filters.filter, member.userId),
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
