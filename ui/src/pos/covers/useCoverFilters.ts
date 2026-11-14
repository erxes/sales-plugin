import { dayEnd, dayStart } from '../../lib/dates.ts';
import { useSearchState } from '../useSearchState.ts';

/** The covers' filters in the address: `?from=&to=&cashier=<id>&cover=<id>`, by shift end. */
export const useCoverFilters = () => {
  const { params, set } = useSearchState('cover');
  const endFrom = dayStart(params.get('from'));
  const endTo = dayEnd(params.get('to'));
  const cashier = params.get('cashier');

  const filters = {
    ...(endFrom ? { endFrom } : {}),
    ...(endTo ? { endTo } : {}),
    ...(cashier ? { userId: cashier } : {}),
  };

  return { params, filters, openCoverId: params.get('cover'), set };
};

export type CoverFilterState = ReturnType<typeof useCoverFilters>;
