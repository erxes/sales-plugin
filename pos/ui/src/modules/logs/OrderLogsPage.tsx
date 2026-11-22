import { useQuery } from '@tanstack/react-query';
import { format } from 'date-fns';
import { ChevronLeft, ChevronRight, HistoryIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useConfig } from '@/hooks/useConfig';
import { dayInput, startOfDay } from '@/lib/dates';
import { orpc } from '@/lib/orpc';
import { HeaderLayout } from '@/modules/header/HeaderLayout';
import { LogChanges, type OrderLog } from './LogChanges';
import { LogFilters, type LogQuery, useUserLabel } from './LogFilters';

const PER_PAGE = 50;

const SOURCE_LABELS: Record<OrderLog['source'], string> = {
  order: 'Захиалгын өөрчлөлт',
  cart: 'Сагсны өөрчлөлт',
  cover: 'Хаалтын устгал',
};

const ACTION_LABELS: Record<OrderLog['action'], string> = {
  create: 'Үүсгэсэн',
  update: 'Өөрчилсөн',
  cancel: 'Цуцалж устгасан',
  return: 'Буцаалт бүртгэсэн',
  delete: 'Устгасан',
};

/** The logs by day and user, in the order they came. */
const groupsOf = (logs: OrderLog[]) => {
  const groups = new Map<string, { day: string; userId: string; entries: OrderLog[] }>();

  for (const log of logs) {
    const day = format(log.occurredAt, 'yyyy-MM-dd');
    const key = `${day}:${log.userId}`;
    const group = groups.get(key) ?? { day, userId: log.userId, entries: [] };

    group.entries.push(log);
    groups.set(key, group);
  }

  return [...groups];
};

const LogEntry = ({ log }: { log: OrderLog }) => {
  const userLabel = useUserLabel();

  return (
    <div className="space-y-2 border-b py-3">
      <div className="flex flex-wrap gap-3 text-xs text-muted-foreground">
        <span className="max-w-full break-words" title={log.userId}>
          Хэрэглэгч: {userLabel(log.userId)}
        </span>
        <time>{format(log.occurredAt, 'HH:mm:ss')}</time>
        <span className="min-w-0 break-all" title={log.orderId ?? undefined}>
          {log.coverId
            ? `Хаалт: ${log.coverId}`
            : log.orderId
              ? `Захиалга: ${log.orderNumber ?? '-'}`
              : `Сагс: ${log.cartId ?? '-'}`}
        </span>
        <span>{SOURCE_LABELS[log.source]}</span>
        <span>{ACTION_LABELS[log.action]}</span>
      </div>
      <LogChanges log={log} />
    </div>
  );
};

const today = () => dayInput(new Date());

/** The query's range as the hub reads it: the whole of each day. */
const rangeOf = ({ startDate, endDate }: LogQuery) => ({
  from: startDate ? startOfDay(startDate) : undefined,
  to: endDate ? new Date(`${endDate}T23:59:59.999`) : undefined,
});

/** The pages back and on; a full page means there may be another. */
const Pager = ({
  page,
  full,
  disabled,
  onPage,
}: {
  page: number;
  full: boolean;
  disabled: boolean;
  onPage: (page: number) => void;
}) => (
  <div className="flex items-center gap-3">
    <Button
      variant="outline"
      size="icon"
      title="Өмнөх хуудас"
      disabled={page <= 1 || disabled}
      onClick={() => onPage(page - 1)}
    >
      <ChevronLeft size={16} />
    </Button>
    <span className="text-sm">{page}</span>
    <Button
      variant="outline"
      size="icon"
      title="Дараах хуудас"
      disabled={!full || disabled}
      onClick={() => onPage(page + 1)}
    >
      <ChevronRight size={16} />
    </Button>
  </div>
);

/** The logs by day and user, or why there are none. */
const LogResults = ({
  logs,
  loading,
  failed,
}: {
  logs: OrderLog[];
  loading: boolean;
  failed: boolean;
}) => {
  const userLabel = useUserLabel();

  if (loading) return <p role="status">Уншиж байна...</p>;

  if (!logs.length) {
    return failed ? null : <p className="text-muted-foreground">Өөрчлөлтийн лог байхгүй.</p>;
  }

  return groupsOf(logs).map(([key, group]) => (
    <section key={key}>
      <h2 className="break-words border-b py-2 text-sm text-muted-foreground">
        {group.day} · {userLabel(group.userId)}
      </h2>
      {group.entries.map((log) => (
        <LogEntry key={log.id} log={log} />
      ))}
    </section>
  ));
};

const isSource = (value: string): value is OrderLog['source'] =>
  value === 'order' || value === 'cart' || value === 'cover';

/** Who changed which order, cart or cash-up, and how: the old change log page, for admins. */
export const OrderLogsPage = () => {
  const { isAdmin } = useConfig();

  const [query, setQuery] = useState<LogQuery>(() => ({
    orderNumber: '',
    source: 'all',
    userId: 'all',
    startDate: today(),
    endDate: today(),
  }));

  const [page, setPage] = useState(1);
  const invalid = Boolean(query.startDate && query.endDate && query.startDate > query.endDate);

  const { data, isLoading, error, refetch } = useQuery({
    ...orpc.logs.list.queryOptions({
      input: {
        orderNumber: query.orderNumber || undefined,
        source: isSource(query.source) ? query.source : undefined,
        userId: query.userId === 'all' ? undefined : query.userId,
        ...rangeOf(query),
        page,
        perPage: PER_PAGE,
      },
    }),
    enabled: isAdmin && !invalid,
    refetchInterval: 10_000,
  });

  if (!isAdmin) return <div className="p-6">Хандах эрхгүй</div>;

  const logs = data?.logs ?? [];

  return (
    <>
      <HeaderLayout>
        <span className="inline-flex items-center gap-1 text-sm font-semibold">
          <HistoryIcon size={18} />
          Өөрчлөлтийн лог
        </span>
      </HeaderLayout>
      <main className="flex-1 space-y-4 overflow-auto p-4">
        <LogFilters
          query={query}
          invalid={invalid}
          loading={isLoading}
          onChange={(change) => {
            setQuery((current) => ({ ...current, ...change }));
            setPage(1);
          }}
          onRefresh={() => void refetch()}
        />
        {invalid && (
          <p role="alert" className="text-destructive">
            Огнооны хязгаар буруу байна.
          </p>
        )}
        {error && (
          <p role="alert" className="text-destructive">
            {error.message}
          </p>
        )}
        {!invalid && <LogResults logs={logs} loading={isLoading} failed={Boolean(error)} />}
        <Pager
          page={page}
          full={logs.length >= PER_PAGE}
          disabled={isLoading || invalid}
          onPage={setPage}
        />
      </main>
    </>
  );
};
