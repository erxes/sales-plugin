import { Link } from 'react-router';
import { OFFLINE_HINT, useSyncStatus } from '@/hooks/useSyncStatus';
import { cn } from '@/lib/utils';

/**
 * Whether the hub's orders reached erxes: all sent, some waiting, or refused; and whether erxes
 * answers at all, so the cashier knows why buyers, loyalty and online payments are off. It opens
 * Settings, where the hub sends them again and shows why.
 */
export const SyncPill = () => {
  const { data, isError } = useSyncStatus();

  if (!data && !isError) return null;

  const refused = data?.refused.length ?? 0;
  const pending = data?.pending ?? 0;

  const state = isError
    ? { tone: 'bg-destructive', text: 'Хаб хариулахгүй байна' }
    : data && !data.online
      ? {
          tone: 'bg-amber-500',
          text: pending ? `${OFFLINE_HINT} · ${pending} захиалга хүлээгдэж байна` : OFFLINE_HINT,
        }
      : refused
        ? { tone: 'bg-destructive', text: `${refused} захиалга буцаагдсан` }
        : pending
          ? { tone: 'bg-amber-500', text: `${pending} захиалга илгээгдээгүй` }
          : { tone: 'bg-success', text: 'Бүгд илгээгдсэн' };

  return (
    <Link
      to="/settings"
      title="Захиалгын илгээлт: тохиргоонд дахин илгээнэ"
      className="hidden h-9 items-center gap-2 rounded-full border px-3 text-xs font-semibold text-foreground hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:inline-flex"
    >
      <span className={cn('size-2 rounded-full', state.tone)} aria-hidden />
      {state.text}
    </Link>
  );
};
