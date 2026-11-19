import { IconCoins, IconUserCircle } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { Badge, type RecordTableColumnDef } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  column,
  CursorTable,
  leadingColumns,
  NameCell,
  TextCell,
} from '~/components/CursorTable.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { ListParams, LoyaltyAccountRow, LoyaltyWallet } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { tierNameOf, useLoyaltyLabels, usePoints } from '@/loyalty/labels.ts';
import { Owner } from '@/loyalty/Owner.tsx';
import { useWallets } from '@/loyalty/record/accountRecord.ts';

const PAGE = 50;

/** Accounts matching the filters, newest first, a page at a time. */
export const useAccounts = (filters: ListParams) =>
  useInfiniteQuery(
    orpc.loyaltyAccounts.list.infiniteOptions({
      input: (cursor) => ({ ...filters, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

/** Each wallet's balance in a few words: "Points 120 · Gold". */
const balancesText = (
  account: LoyaltyAccountRow,
  wallets: Map<string, LoyaltyWallet>,
  formatPoints: (value: number) => string,
) =>
  account.balances
    .map((balance) => {
      const wallet = wallets.get(balance.walletId);
      const tier = balance.tier ? ` · ${tierNameOf(wallet, balance.tier)}` : '';

      return `${wallet?.name ?? ''} ${formatPoints(balance.balance)}${tier}`;
    })
    .join(', ');

const Opened = ({ account }: { account: LoyaltyAccountRow }) => (
  <TextCell>{useDates().date(account.createdAt)}</TextCell>
);

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<LoyaltyAccountRow>[] => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const formatPoints = usePoints();
  const wallets = new Map((useWallets().data ?? []).map((wallet) => [wallet.id, wallet]));

  return [
    ...leadingColumns<LoyaltyAccountRow>(onOpen),
    column<LoyaltyAccountRow>(
      'name',
      t('account-number', 'Account number'),
      FIELD_ICONS.number,
      170,
      (account) => <NameCell onOpen={() => onOpen(account.id)}>{account.number}</NameCell>,
    ),
    column<LoyaltyAccountRow>('owner', t('owner', 'Owner'), IconUserCircle, 220, (account) => (
      <span className="flex h-8 min-w-0 items-center px-1">
        <Owner type={account.ownerType} id={account.ownerId} />
      </span>
    )),
    column<LoyaltyAccountRow>('balances', t('balances', 'Balances'), IconCoins, 320, (account) => (
      <TextCell>{balancesText(account, wallets, formatPoints)}</TextCell>
    )),
    column<LoyaltyAccountRow>(
      'status',
      t('status', 'Status'),
      FIELD_ICONS.status,
      110,
      (account) => (
        <span className="flex h-8 items-center px-2">
          <Badge variant={account.status === 'active' ? 'secondary' : 'warning'}>
            {labels.status[account.status]}
          </Badge>
        </span>
      ),
    ),
    column<LoyaltyAccountRow>('opened', t('opened', 'Opened'), FIELD_ICONS.date, 130, (account) => (
      <Opened account={account} />
    )),
  ];
};

/** The accounts list: number, owner, balances, status; the number opens the account. */
export const AccountsTable = ({
  query,
  filtered,
  empty,
  onOpen,
}: {
  query: ReturnType<typeof useAccounts>;
  filtered: boolean;
  empty: ReactNode;
  onOpen: (id: string) => void;
}) => (
  <CursorTable
    tableId="sales_loyalty_accounts"
    columns={useColumns(onOpen)}
    rows={query.data?.pages.flatMap((page) => page.items) ?? []}
    loading={query.isPending}
    error={query.error}
    retry={() => void query.refetch()}
    hasNextPage={query.hasNextPage}
    fetchNextPage={() => void query.fetchNextPage()}
    filtered={filtered}
    empty={empty}
  />
);
