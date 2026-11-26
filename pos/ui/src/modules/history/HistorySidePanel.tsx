import { OrderDetail } from './OrderDetail';
import { OrderReturn } from './OrderReturn';
import { useHistoryPanel } from './useHistoryPanel';

/** The order the URL names, beside the list: its detail, or the form that returns it. */
export const HistorySidePanel = () => {
  const [panel, setPanel] = useHistoryPanel();

  if (panel?.view === 'return')
    return <OrderReturn key={panel.id} id={panel.id} onClose={() => setPanel(null)} />;

  return <OrderDetail id={panel?.id ?? null} onClose={() => setPanel(null)} />;
};
