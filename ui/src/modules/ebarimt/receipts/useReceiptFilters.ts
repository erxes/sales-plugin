import { useDateRange } from '~/components/DateRangeMenu.tsx';
import { useFilterValue } from '~/components/ListFilter.tsx';
import { dayEnd, dayStart } from '~/lib/dates.ts';
import { CONTENT_TYPES, isOneOf, RECEIPT_STATUSES } from '@/ebarimt/labels.ts';

/**
 * The receipts' filters from the address, as the filter bar keeps them:
 * `?searchValue=&status=&type=&date=YYYY-MM-DD,YYYY-MM-DD`.
 */
export const useReceiptFilters = () => {
  const search = useFilterValue('searchValue');
  const status = useFilterValue('status');
  const contentType = useFilterValue('type');
  const { from, to } = useDateRange('date');

  const filters = {
    ...(search ? { search } : {}),
    ...(isOneOf(RECEIPT_STATUSES, status) ? { status } : {}),
    ...(isOneOf(CONTENT_TYPES, contentType) ? { contentType } : {}),
    ...(from ? { createdFrom: dayStart(from) } : {}),
    ...(to ? { createdTo: dayEnd(to) } : {}),
  };

  return { filters, filtered: Object.keys(filters).length > 0 };
};

export type ReceiptFilters = ReturnType<typeof useReceiptFilters>['filters'];
