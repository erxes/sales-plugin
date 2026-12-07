import { IconPlus } from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import { Button, type TRelationTabProps, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { useMe } from '~/lib/me.ts';
import type { OwnerType } from '~/lib/types.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { addSalesStyles } from '~/pluginStyles.ts';
import { useVoucherEnd, useVoucherGives } from './gives.ts';
import { OPEN_STATES, useVoucherLabels, type Voucher, VOUCHER_STATES } from './labels.ts';
import { VOUCHER_TYPE } from './record/voucherRecord.ts';

addSalesStyles();

const PAGE = 10;

type Owned = { ownerType: OwnerType; ownerId: string };

/** The states a voucher no longer works in: used, cancelled or past its end. */
const CLOSED_STATES = VOUCHER_STATES.filter((state) => !OPEN_STATES.some((open) => open === state));

/** The list's filter for vouchers in one of `states`, as the filter bar sends it. */
const stateIn = (states: readonly Voucher['state'][]) =>
  JSON.stringify({ match: 'all', rules: [{ path: 'subject.state', op: 'in', value: states }] });

/** The owner's vouchers that still work, every one, then the rest newest first, a page at a time. */
const useOwnerVouchers = (owner: Owned) => {
  const running = useQuery(
    orpc.vouchers.list.queryOptions({
      input: { ...owner, filter: stateIn(OPEN_STATES), limit: 100 },
    }),
  );

  const closed = useInfiniteQuery(
    orpc.vouchers.list.infiniteOptions({
      input: (cursor) => ({ ...owner, filter: stateIn(CLOSED_STATES), limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  return {
    rows: [
      ...(running.data?.items ?? []),
      ...(closed.data?.pages.flatMap((page) => page.items) ?? []),
    ],
    loading: running.isPending || closed.isPending,
    error: running.error ?? closed.error,
    closed,
  };
};

/**
 * The owner's vouchers: those that still work first, each with what it gives, its state and end,
 * opening on top in the same panel. "Give a voucher" opens the draft for them.
 */
const OwnerVouchers = ({ ownerType, ownerId }: Owned) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const labels = useVoucherLabels();
  const { open, openNew } = useOpenRecord();
  const { rows, loading, error, closed } = useOwnerVouchers({ ownerType, ownerId });
  const gives = useVoucherGives(rows);
  const endOf = useVoucherEnd();

  return (
    <section className="flex flex-col">
      {me.can('voucher.issue') && (
        <div className="flex px-2 pt-2 pb-1">
          <Button
            variant="ghost"
            size="xs"
            className="ml-auto"
            onClick={() => openNew(VOUCHER_TYPE, { ownerType, ownerIds: [ownerId] })}
          >
            <IconPlus />
            {t('voucher-give-one', 'Give a voucher')}
          </Button>
        </div>
      )}
      <RecordRows loading={loading} error={error} empty={!rows.length}>
        {rows.map((voucher) => {
          const end = endOf(voucher);

          return (
            <RecordRow
              key={voucher.id}
              onOpen={() => open({ contentType: VOUCHER_TYPE, contentId: voucher.id })}
              name={voucher.campaignTitle}
              amount={gives(voucher)}
              status={[
                labels.state[voucher.state],
                end.soon && t('voucher-ends-soon', 'ends {{when}}', { when: end.soon }),
              ]
                .filter(Boolean)
                .join(' · ')}
              date={
                voucher.expiresAt
                  ? t('voucher-works-until', 'Until {{date}}', { date: end.day })
                  : end.day
              }
            />
          );
        })}
      </RecordRows>
      {closed.hasNextPage && (
        <Button
          variant="ghost"
          size="sm"
          className="self-start"
          disabled={closed.isFetchingNextPage}
          onClick={() => void closed.fetchNextPage()}
        >
          {t('load-more', 'Load more')}
        </Button>
      )}
    </section>
  );
};

/** The owner the host record is: core's customer or company itself. */
const ownerOf = ({ contentType, contentId }: TRelationTabProps): Owned | null => {
  if (contentType === 'core:customer') return { ownerType: 'customer', ownerId: contentId };

  return contentType === 'core:company' ? { ownerType: 'company', ownerId: contentId } : null;
};

/**
 * "Vouchers" on a customer or company, for members who may see vouchers. Their points are core's,
 * on its own Loyalty tab.
 */
export const VouchersTab = (props: TRelationTabProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const owner = ownerOf(props);
  const allowed = me.sees('voucher.view');

  if (me.loading || !owner || !allowed) {
    return (
      <div className="p-1">
        <RecordRows
          denied={
            !me.loading && !allowed
              ? t('no-voucher-access', 'You don’t have access to vouchers.')
              : undefined
          }
          loading={me.loading}
          error={null}
          empty
        >
          {null}
        </RecordRows>
      </div>
    );
  }

  return (
    <div className="p-1">
      <OwnerVouchers {...owner} />
    </div>
  );
};
