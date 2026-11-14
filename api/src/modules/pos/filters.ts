import type { PluginMember } from '@erxes/plugin-sdk';
import { and, eq, gte, ilike, inArray, isNotNull, isNull, lte, notInArray, or } from 'drizzle-orm';
import { posOrders } from '#/db/schema/pos.ts';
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
    filters.buyerType ? eq(posOrders.buyerType, filters.buyerType) : undefined,
    filters.buyerId ? eq(posOrders.buyerId, filters.buyerId) : undefined,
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
