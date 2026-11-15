import { useSearchParams } from 'react-router-dom';
import { dayEnd, dayStart } from '~/lib/dates.ts';
import { CONTENT_TYPES, isOneOf, RECEIPT_STATUSES } from '@/ebarimt/labels.ts';

/**
 * The receipts' filters, kept in the address:
 * `?q=&status=&type=&from=YYYY-MM-DD&to=YYYY-MM-DD&receipt=<id>`.
 */
export const useReceiptFilters = () => {
  const [params, setParams] = useSearchParams();
  const status = params.get('status');
  const contentType = params.get('type');
  const from = params.get('from');
  const to = params.get('to');

  const filters = {
    ...(params.get('q') ? { search: params.get('q') ?? '' } : {}),
    ...(isOneOf(RECEIPT_STATUSES, status) ? { status } : {}),
    ...(isOneOf(CONTENT_TYPES, contentType) ? { contentType } : {}),
    ...(from ? { createdFrom: dayStart(from) } : {}),
    ...(to ? { createdTo: dayEnd(to) } : {}),
  };

  const set = (changes: Record<string, string | null>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);

        for (const [key, value] of Object.entries(changes)) {
          if (value) next.set(key, value);
          else next.delete(key);
        }

        return next;
      },
      { replace: !('receipt' in changes) },
    );

  return { filters, from, to, openReceiptId: params.get('receipt'), set };
};

export type ReceiptFilterState = ReturnType<typeof useReceiptFilters>;
