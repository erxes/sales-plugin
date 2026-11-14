import { useSearchParams } from 'react-router-dom';
import { PRIORITIES, type Priority } from '../lib/types.ts';

const isPriority = (value: string | null): value is Priority =>
  PRIORITIES.some((priority) => priority === value);

const listOf = (value: string | null) => (value ? value.split(',').filter(Boolean) : []);

/**
 * The board's filters, kept in the address so a filtered board can be shared:
 * `?q=&mine=1&priority=&labels=a,b&assignees=a,b&departments=a,b&branches=a,b&view=list&deal=<id>`.
 */
export const useDealFilters = () => {
  const [params, setParams] = useSearchParams();
  const priority = params.get('priority');
  const labelIds = listOf(params.get('labels'));
  const assignedUserIds = listOf(params.get('assignees'));
  const departmentIds = listOf(params.get('departments'));
  const branchIds = listOf(params.get('branches'));

  const filters = {
    ...(params.get('q') ? { search: params.get('q') ?? '' } : {}),
    ...(params.get('mine') ? { mine: true } : {}),
    ...(isPriority(priority) ? { priority } : {}),
    ...(labelIds.length ? { labelIds } : {}),
    ...(assignedUserIds.length ? { assignedUserIds } : {}),
    ...(departmentIds.length ? { departmentIds } : {}),
    ...(branchIds.length ? { branchIds } : {}),
  };

  const set = (key: string, value: string | string[] | boolean | null) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);
        const text = Array.isArray(value) ? value.join(',') : value === true ? '1' : value || '';

        if (text) next.set(key, text);
        else next.delete(key);

        return next;
      },
      { replace: key !== 'deal' },
    );

  return {
    filters,
    filtered: Object.keys(filters).length > 0,
    view: params.get('view') === 'list' ? ('list' as const) : ('board' as const),
    openDealId: params.get('deal'),
    set,
  };
};
