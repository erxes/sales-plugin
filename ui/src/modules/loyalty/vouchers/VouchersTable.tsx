import { IconGiftCard, IconUserCircle } from '@tabler/icons-react';
import { useInfiniteQuery } from '@tanstack/react-query';
import { type RecordTableColumnDef, RecordTableInlineCell } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  column,
  CursorTable,
  leadingColumns,
  RecordCell,
  TextCell,
} from '~/components/CursorTable.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import type { ListParams } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { Owner } from '@/loyalty/Owner.tsx';
import { useVoucherEnd, useVoucherGives, type VoucherEnd } from './gives.ts';
import type { Voucher } from './labels.ts';
import { VOUCHER_TYPE } from './record/voucherRecord.ts';
import { VoucherStateBadge } from './VoucherStateBadge.tsx';

const PAGE = 50;

/** Vouchers matching the filters, newest first, a page at a time, with how many match. */
export const useVouchers = (filters: ListParams) =>
  useInfiniteQuery(
    orpc.vouchers.list.infiniteOptions({
      input: (cursor) => ({ ...filters, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

/** When it stops working; an open one ending within a week reads amber, with how soon. */
const EndCell = ({ end }: { end: VoucherEnd }) => (
  <RecordTableInlineCell>
    <span className="flex min-w-0 items-center gap-1.5">
      <span className="truncate">{end.day}</span>
      {end.soon && <span className="flex-none text-xs text-warning-text">{end.soon}</span>}
    </span>
  </RecordTableInlineCell>
);

const When = ({ date }: { date: Date | null }) => <TextCell>{useDates().date(date)}</TextCell>;

const useColumns = (
  rows: Voucher[],
  onOpen: (id: string) => void,
): RecordTableColumnDef<Voucher>[] => {
  const { t } = useTranslation('sales');
  const gives = useVoucherGives(rows);
  const endOf = useVoucherEnd();

  return [
    ...leadingColumns<Voucher>(onOpen),
    column<Voucher>('name', t('voucher-gives', 'What it gives'), IconGiftCard, 180, (voucher) => (
      <RecordCell record={{ contentType: VOUCHER_TYPE, contentId: voucher.id }}>
        {gives(voucher)}
      </RecordCell>
    )),
    column<Voucher>('owner', t('owner', 'Owner'), IconUserCircle, 200, (voucher) => (
      <span className="flex h-8 min-w-0 items-center px-1">
        <Owner type={voucher.ownerType} id={voucher.ownerId} />
      </span>
    )),
    column<Voucher>('campaign', t('campaign', 'Campaign'), FIELD_ICONS.labels, 180, (voucher) => (
      <TextCell>{voucher.campaignTitle}</TextCell>
    )),
    column<Voucher>('state', t('status', 'Status'), FIELD_ICONS.status, 120, (voucher) => (
      <span className="flex h-8 items-center px-2">
        <VoucherStateBadge state={voucher.state} />
      </span>
    )),
    column<Voucher>(
      'expiresAt',
      t('voucher-expires', 'Expires'),
      FIELD_ICONS.closeDate,
      180,
      (voucher) => <EndCell end={endOf(voucher)} />,
    ),
    column<Voucher>('createdAt', t('voucher-given', 'Given'), FIELD_ICONS.date, 130, (voucher) => (
      <When date={voucher.createdAt} />
    )),
    column<Voucher>('usedAt', t('voucher-used', 'Used'), FIELD_ICONS.paid, 130, (voucher) => (
      <When date={voucher.usedAt} />
    )),
  ];
};

/** The vouchers: what each gives (opening it), its owner, campaign, state and dates. */
export const VouchersTable = ({
  query,
  filtered,
  empty,
  onOpen,
}: {
  query: ReturnType<typeof useVouchers>;
  filtered: boolean;
  empty: ReactNode;
  onOpen: (id: string) => void;
}) => {
  const rows = query.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <CursorTable
      tableId="sales_vouchers"
      columns={useColumns(rows, onOpen)}
      rows={rows}
      loading={query.isPending}
      error={query.error}
      retry={() => void query.refetch()}
      hasNextPage={query.hasNextPage}
      fetchNextPage={() => void query.fetchNextPage()}
      filtered={filtered}
      empty={empty}
    />
  );
};
