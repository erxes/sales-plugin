import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RecordRows } from '~/components/RecordRows.tsx';
import { useDates } from '~/lib/format.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { LoyaltyEntry, LoyaltyWallet } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { tierNameOf, useLoyaltyLabels, usePoints } from '@/loyalty/labels.ts';
import { useWallets } from './accountRecord.ts';

const PAGE = 30;

/** Who made a change: an automation or period run by name, else the member. */
type Made = { createdBy: string | null; viaName: string | null };

const useVia = (rows: Made[]) => {
  const members = useMembers(rows.map((row) => (row.viaName ? null : row.createdBy)));

  return (row: Made) =>
    row.viaName ?? nameOf(row.createdBy ? members.get(row.createdBy) : undefined);
};

const Line = ({
  main,
  amount,
  sub,
  date,
}: {
  main: string;
  amount?: string;
  sub: string;
  date: string;
}) => (
  <li className="flex flex-col gap-0.5 px-2 py-1.5 text-xs">
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate font-medium">{main}</span>{' '}
      {amount && <span className="ml-auto flex-none tabular-nums">{amount}</span>}
    </span>{' '}
    <span className="flex min-w-0 items-center gap-2 text-muted-foreground">
      <span className="truncate">{sub}</span> <span className="ml-auto flex-none">{date}</span>
    </span>
  </li>
);

/** An entry's points with their sign: what it did to the balance. */
const signed = (entry: LoyaltyEntry, formatPoints: (value: number) => string) =>
  `${entry.points > 0 ? '+' : ''}${formatPoints(entry.points)}`;

/** Every change to the account's points, newest first, a page at a time. */
export const AccountHistoryTab = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const formatPoints = usePoints();
  const dates = useDates();
  const wallets = new Map((useWallets().data ?? []).map((wallet) => [wallet.id, wallet]));

  const entries = useInfiniteQuery(
    orpc.loyaltyAccounts.entries.infiniteOptions({
      input: (cursor) => ({ accountId: contentId, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const items = entries.data?.pages.flatMap((page) => page.items) ?? [];
  const via = useVia(items);

  return (
    <div className="flex flex-col gap-1 p-1">
      <RecordRows loading={entries.isPending} error={entries.error} empty={!items.length}>
        {items.map((entry) => (
          <Line
            key={entry.id}
            main={`${labels.action[entry.action]} · ${wallets.get(entry.walletId)?.name ?? ''}`}
            amount={signed(entry, formatPoints)}
            sub={[entry.description, via(entry)].filter(Boolean).join(' · ')}
            date={dates.dateTime(entry.createdAt)}
          />
        ))}
      </RecordRows>
      {entries.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          disabled={entries.isFetchingNextPage}
          onClick={() => void entries.fetchNextPage()}
        >
          {t('load-more', 'Load more')}
        </Button>
      )}
    </div>
  );
};

/** The tier moves of the account, newest first: from, to and who moved it. */
export const AccountTiersTab = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  const wallets = new Map<string, LoyaltyWallet>(
    (useWallets().data ?? []).map((wallet) => [wallet.id, wallet]),
  );

  const logs = useQuery(
    orpc.loyaltyAccounts.tierLogs.queryOptions({ input: { accountId: contentId, limit: 100 } }),
  );

  const items = logs.data ?? [];
  const via = useVia(items);

  return (
    <div className="p-1">
      <RecordRows loading={logs.isPending} error={logs.error} empty={!items.length}>
        {items.map((log) => {
          const wallet = wallets.get(log.walletId);

          return (
            <Line
              key={log.id}
              main={t('tier-from-to', '{{from}} → {{to}}', {
                from: tierNameOf(wallet, log.fromTier),
                to: tierNameOf(wallet, log.toTier),
              })}
              sub={[wallet?.name, log.targetName, via(log)].filter(Boolean).join(' · ')}
              date={dates.dateTime(log.createdAt)}
            />
          );
        })}
      </RecordRows>
    </div>
  );
};
