import { IconDots, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Button,
  DropdownMenu,
  Skeleton,
  Spinner,
  type TRecordSlotProps,
  useConfirm,
  useRecordPanel,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ErrorState } from '~/components/States.tsx';
import { useMe } from '~/lib/me.ts';
import { useRemoveHandlers } from '~/lib/mutations.ts';
import { client } from '~/orpc.ts';
import type { VoucherDetail as Voucher } from '@/loyalty/vouchers/labels.ts';
import { VoucherStateBadge } from '@/loyalty/vouchers/VoucherStateBadge.tsx';
import { ChangeSections } from './VoucherChanges.tsx';
import { HistorySection } from './VoucherHistory.tsx';
import { SalesSection, TermsSection } from './VoucherSections.tsx';
import { useVoucher, VOUCHER_KEYS } from './voucherRecord.ts';

/** The panel header's title: the voucher's campaign and its state. */
export const VoucherTitle = ({ contentId }: TRecordSlotProps) => {
  const voucher = useVoucher(contentId);

  if (voucher.isPending) return <Skeleton className="h-4 w-32" />;

  if (!voucher.data) return <span className="truncate">{voucher.error?.message}</span>;

  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate">{voucher.data.campaignTitle}</span>
      <VoucherStateBadge state={voucher.data.state} />
    </span>
  );
};

/** Only a voucher nothing ever used can go: unused, and never on a sale. */
const removable = (voucher: Voucher) => voucher.status === 'new' && voucher.uses.length === 0;

/**
 * The header's menu: delete, with its history, a voucher nothing ever used. A sale that took it
 * meanwhile keeps it, and the member hears so.
 */
export const VoucherActions = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const { confirm } = useConfirm();
  const panel = useRecordPanel();
  const voucher = useVoucher(contentId);

  // Deleted, the voucher leaves the panel (or its own page).
  const remove = useMutation({
    ...useRemoveHandlers(VOUCHER_KEYS, () => panel?.dismiss()),
    mutationFn: async ({ id }: { id: string }) => {
      const { removed } = await client.vouchers.remove({ ids: [id] });

      if (!removed.includes(id)) {
        throw new Error(t('voucher-kept', 'A sale took this voucher meanwhile, so it stays.'));
      }

      return removed;
    },
  });

  if (!me.can('voucher.issue') || !voucher.data || !removable(voucher.data)) return null;

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('voucher-actions', 'Voucher actions')}
          />
        }
      >
        <IconDots className="size-4" />
      </DropdownMenu.Trigger>
      <DropdownMenu.Content align="end">
        <DropdownMenu.Item
          variant="destructive"
          disabled={remove.isPending}
          onClick={() =>
            void confirm({
              message: t('voucher-remove-confirm', 'Delete this voucher and its history?'),
            }).then(() => remove.mutate({ id: contentId }))
          }
        >
          <IconTrash />
          {t('delete', 'Delete')}
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};

/**
 * The Detail tab: what the voucher gives and where it stands, the sales it is on, its history,
 * then marking it used or cancelling it for a member who gives vouchers.
 */
export const VoucherDetail = ({ contentId }: TRecordSlotProps) => {
  const voucher = useVoucher(contentId);

  if (voucher.error) {
    return <ErrorState error={voucher.error} retry={() => void voucher.refetch()} />;
  }

  if (!voucher.data) return <Spinner area="lg" />;

  return (
    <>
      <TermsSection voucher={voucher.data} />
      <SalesSection voucher={voucher.data} />
      <HistorySection voucher={voucher.data} />
      <ChangeSections voucher={voucher.data} />
    </>
  );
};
