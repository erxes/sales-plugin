import { escapeLike } from '@erxes/plugin-sdk/filter';
import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, gte, ilike, inArray, isNotNull, isNull, lte, notInArray, or } from 'drizzle-orm';
import { posOrders } from '#/db/schema/pos.ts';
import { compileListFilter, type ListFields } from '#/modules/listFilter.ts';
import { subteams } from '#/modules/teams/teams.service.ts';
import type { OrderFilters } from './schemas.ts';

const cashier = (member: PluginMember, userId: OrderFilters['userId']) => {
  if (!userId) return undefined;

  if (userId === 'none') return isNull(posOrders.userId);

  return eq(posOrders.userId, userId === 'me' ? member.userId : userId);
};

const paid = (wanted: boolean | undefined) => {
  if (wanted === undefined) return undefined;

  return wanted ? isNotNull(posOrders.paidAt) : isNull(posOrders.paidAt);
};

/** What the orders' filter bar narrows by: `subject.<column>` as the UI's fields name them. */
const orderFilterFields: ListFields = {
  'subject.number': { expr: posOrders.number, type: 'text' },
  'subject.status': { expr: posOrders.status, type: 'select' },
  'subject.type': { expr: posOrders.type, type: 'select' },
  'subject.origin': { expr: posOrders.origin, type: 'text' },
  'subject.slotCode': { expr: posOrders.slotCode, type: 'text' },
  'subject.userId': { expr: posOrders.userId, type: 'member' },
  'subject.branchId': { expr: posOrders.branchId, type: 'select', teams: true },
  'subject.departmentId': { expr: posOrders.departmentId, type: 'select', teams: true },
  'subject.totalAmount': { expr: posOrders.totalAmount, type: 'number' },
  'subject.createdAt': { expr: posOrders.createdAt, type: 'date' },
  'subject.paidAt': { expr: posOrders.paidAt, type: 'date' },
};

/** Orders the customers or the companies bought. */
const bought = ({ customerIds, companyIds }: OrderFilters) =>
  customerIds?.length || companyIds?.length
    ? or(
        customerIds?.length
          ? and(eq(posOrders.buyerType, 'customer'), inArray(posOrders.buyerId, customerIds))
          : undefined,
        companyIds?.length
          ? and(eq(posOrders.buyerType, 'company'), inArray(posOrders.buyerId, companyIds))
          : undefined,
      )
    : undefined;

/** The filters as one condition on `posOrders`. */
export const orderConditions = (member: PluginMember, filters: OrderFilters) => {
  const search = filters.search ? `%${escapeLike(filters.search)}%` : undefined;

  return and(
    filters.posId ? eq(posOrders.posId, filters.posId) : undefined,
    search
      ? or(
          ilike(posOrders.number, search),
          ilike(posOrders.origin, search),
          ilike(posOrders.description, search),
        )
      : undefined,
    filters.paidFrom ? gte(posOrders.paidAt, filters.paidFrom) : undefined,
    filters.paidTo ? lte(posOrders.paidAt, filters.paidTo) : undefined,
    filters.createdFrom ? gte(posOrders.createdAt, filters.createdFrom) : undefined,
    filters.createdTo ? lte(posOrders.createdAt, filters.createdTo) : undefined,
    paid(filters.paid),
    cashier(member, filters.userId),
    bought(filters),
    compileListFilter(orderFilterFields, filters.filter, member.userId),
    filters.types?.length ? inArray(posOrders.type, filters.types) : undefined,
    filters.statuses?.length ? inArray(posOrders.status, filters.statuses) : undefined,
    filters.excludeStatuses?.length
      ? notInArray(posOrders.status, filters.excludeStatuses)
      : undefined,
    filters.dealId ? eq(posOrders.dealId, filters.dealId) : undefined,
    filters.branchId ? inArray(posOrders.branchId, subteams([filters.branchId])) : undefined,
    filters.departmentId
      ? inArray(posOrders.departmentId, subteams([filters.departmentId]))
      : undefined,
  );
};
