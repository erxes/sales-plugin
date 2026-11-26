import { useQuery } from '@tanstack/react-query';
import { ArrowRightIcon, HistoryIcon } from 'lucide-react';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import { orpc } from '@/lib/orpc';
import { cn } from '@/lib/utils';
import { ORDER_LOG_ACTIONS, type OrderLog } from '@/modules/logs/orderLogUtils';
import { useUserLabel } from '@/modules/logs/useUserLabel';
import { type ChangeLine, changeLines } from './changeLines';

const Line = ({ line }: { line: ChangeLine }) => (
  <div className="flex flex-wrap items-center gap-x-3 gap-y-1 px-3 py-2 text-[13px]">
    <span className="min-w-0 flex-1 truncate text-muted-foreground">{line.label}</span>
    <span className="flex min-w-0 items-center gap-1.5 font-medium">
      {line.before !== undefined && (
        <>
          <span className="break-all text-muted-foreground line-through decoration-muted-foreground/50">
            {line.before}
          </span>
          <ArrowRightIcon className="h-3.5 w-3.5 flex-none text-muted-foreground" />
        </>
      )}
      <span
        className={cn(
          'break-all',
          line.tone === 'added' && 'rounded bg-success/10 px-1.5 py-0.5 text-success',
          line.tone === 'removed' && 'rounded bg-destructive/10 px-1.5 py-0.5 text-destructive',
        )}
      >
        {line.after}
      </span>
    </span>
  </div>
);

/** One change on the timeline: when, who and what they did, then each line it changed. */
const LogEntry = ({ log, author }: { log: OrderLog; author: string }) => {
  const { currency } = useConfig();
  const lines = changeLines(log, currency);

  return (
    <li className="relative pl-6">
      <span className="absolute left-0 top-1 h-[11px] w-[11px] rounded-full border-2 border-background bg-primary ring-1 ring-primary/30" />
      <div className="mb-2 flex flex-wrap items-center gap-x-2 text-xs text-muted-foreground">
        <span className="font-medium tabular-nums text-foreground">
          {formatDate(log.occurredAt)}
        </span>
        <span>· {author}</span>
        <span>· {ORDER_LOG_ACTIONS[log.action].label}</span>
      </div>
      {lines.length ? (
        <div className="divide-y rounded-lg border bg-background">
          {lines.map((line) => (
            <Line key={line.key} line={line} />
          ))}
        </div>
      ) : (
        <div className="text-xs text-muted-foreground">Харагдах өөрчлөлт алга</div>
      )}
    </li>
  );
};

/** Who changed the order and what, newest first: admins see it in the order's panel. */
export const OrderChangeLogs = ({ orderId }: { orderId: string }) => {
  const { isAdmin } = useConfig();
  const userLabel = useUserLabel();

  const { data } = useQuery({
    ...orpc.logs.list.queryOptions({ input: { orderId, perPage: 200 } }),
    enabled: isAdmin,
  });

  const logs = data?.logs ?? [];

  if (!logs.length)
    return (
      <div className="flex flex-col items-center gap-2 py-12 text-muted-foreground">
        <HistoryIcon className="h-8 w-8" strokeWidth={1.5} />
        <span className="text-xs font-medium">Өөрчлөлт бүртгэгдээгүй</span>
      </div>
    );

  return (
    <div className="px-1 py-2">
      <ol className="relative space-y-5 before:absolute before:bottom-2 before:left-[5px] before:top-2 before:w-px before:bg-border">
        {logs.map((log) => (
          <LogEntry key={log.id} log={log} author={userLabel(log.userId)} />
        ))}
      </ol>
    </div>
  );
};
