import { useFilterList, useFilterValue } from '~/components/ListFilter.tsx';
import { PRIORITIES, type Priority } from '~/lib/types.ts';

const isPriority = (value: string | null): value is Priority =>
  PRIORITIES.some((priority) => priority === value);

/**
 * The deals' filters from the address, as the filter bar keeps them:
 * `?searchValue=&mine=1&priority=&labels=a,b&assignees=a,b&departments=a,b&branches=a,b`.
 */
export const useDealFilters = () => {
  const search = useFilterValue('searchValue');
  const mine = useFilterValue('mine');
  const priority = useFilterValue('priority');
  const labelIds = useFilterList('labels');
  const assignedUserIds = useFilterList('assignees');
  const departmentIds = useFilterList('departments');
  const branchIds = useFilterList('branches');

  const filters = {
    ...(search ? { search } : {}),
    ...(mine ? { mine: true } : {}),
    ...(isPriority(priority) ? { priority } : {}),
    ...(labelIds.length ? { labelIds } : {}),
    ...(assignedUserIds.length ? { assignedUserIds } : {}),
    ...(departmentIds.length ? { departmentIds } : {}),
    ...(branchIds.length ? { branchIds } : {}),
  };

  return { filters, filtered: Object.keys(filters).length > 0 };
};

export type DealFilters = ReturnType<typeof useDealFilters>['filters'];
