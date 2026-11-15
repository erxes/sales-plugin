import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, gte, ilike, inArray, isNotNull, isNull, lte, notInArray, or } from 'drizzle-orm';
import { posOrders } from '#/db/schema/pos.ts';
import { type FilterFields, filterSql } from '#/modules/listFilter.ts';
import { escapeLike } from '#/modules/shared.ts';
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
const orderFilterFields: FilterFields = {
  'subject.number': { column: posOrders.number, type: 'text' },
  'subject.status': { column: posOrders.status, type: 'select' },
  'subject.type': { column: posOrders.type, type: 'select' },
  'subject.origin': { column: posOrders.origin, type: 'text' },
  'subject.slotCode': { column: posOrders.slotCode, type: 'text' },
  'subject.userId': { column: posOrders.userId, type: 'member' },
  'subject.branchId': { column: posOrders.branchId, type: 'select', widen: subteams },
  'subject.departmentId': { column: posOrders.departmentId, type: 'select', widen: subteams },
  'subject.totalAmount': { column: posOrders.totalAmount, type: 'number' },
  'subject.createdAt': { column: posOrders.createdAt, type: 'date' },
  'subject.paidAt': { column: posOrders.paidAt, type: 'date' },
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
    filters.filter ? filterSql(filters.filter, orderFilterFields, member.userId) : undefined,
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
