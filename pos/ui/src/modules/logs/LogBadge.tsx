import { Badge } from '@/components/ui/badge';
import { ORDER_LOG_ACTIONS, ORDER_LOG_SOURCES, type OrderLog } from './orderLogUtils';

type Tone = (typeof ORDER_LOG_SOURCES)[OrderLog['source']]['tone'];

const LogBadge = ({ tone, label }: { tone: Tone; label: string }) => (
  <Badge variant={tone} className="h-6 rounded-sm py-0">
    {label}
  </Badge>
);

/** Where the change was made: an order, a cart or a cash-up. */
export const SourceBadge = ({ log }: { log: OrderLog }) => (
  <LogBadge {...ORDER_LOG_SOURCES[log.source]} />
);

/** What the change did. */
export const ActionBadge = ({ log }: { log: OrderLog }) => (
  <LogBadge {...ORDER_LOG_ACTIONS[log.action]} />
);
