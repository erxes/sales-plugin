import { useSearchParams } from 'react-router-dom';
import { CONTENT_TYPES, isOneOf, RECEIPT_STATUSES } from '../labels.ts';

/** `2026-11-14` as the start of that day, in the member's time zone. */
const dayStart = (value: string | null) => (value ? new Date(`${value}T00:00:00`) : undefined);

const dayEnd = (value: string | null) => (value ? new Date(`${value}T23:59:59.999`) : undefined);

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
