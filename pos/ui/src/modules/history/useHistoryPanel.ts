import { z } from 'zod';
import { useMultiQueryState } from '@/hooks/useQueryState';

/** What the history's side panel shows: an order's detail, or the form that returns it. */
type HistoryPanel = { view: 'detail' | 'return'; id: string };

const PanelQuery = z.object({ orderId: z.string(), orderView: z.literal('return') });

/** The history's side panel, kept in the URL: the order it shows, and whether to return it. */
export const useHistoryPanel = () => {
  const [query, setQuery] = useMultiQueryState(PanelQuery);

  const panel: HistoryPanel | null = query.orderId
    ? { id: query.orderId, view: query.orderView ?? 'detail' }
    : null;

  const setPanel = (next: HistoryPanel | null) =>
    setQuery({ orderId: next?.id ?? null, orderView: next?.view === 'return' ? 'return' : null });

  return [panel, setPanel] as const;
};
