import { IconDots, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Button,
  DropdownMenu,
  RecordFacts,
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
import { Owner } from '@/loyalty/Owner.tsx';
import { useVoucherEnd, useVoucherGives } from '@/loyalty/vouchers/gives.ts';
import type { VoucherDetail as Voucher } from '@/loyalty/vouchers/labels.ts';
import { VoucherStateBadge } from '@/loyalty/vouchers/VoucherStateBadge.tsx';
import { VoucherNext } from './VoucherChanges.tsx';
import { HistorySection } from './VoucherHistory.tsx';
import { SalesSection, TermsSection } from './VoucherSections.tsx';
import { useVoucher, VOUCHER_KEYS } from './voucherRecord.ts';

/** The heading: the voucher's campaign. */
export const VoucherTitle = ({ contentId }: TRecordSlotProps) => {
  const voucher = useVoucher(contentId);

  if (voucher.isPending) return <Skeleton className="h-6 w-40" />;

  return voucher.data?.campaignTitle ?? voucher.error?.message;
};

/** Under the name: the voucher's state and whose it is, one click away. */
export const VoucherSubtitle = ({ contentId }: TRecordSlotProps) => {
  const { data: voucher } = useVoucher(contentId);

  if (!voucher) return null;

  return (
    <>
      <VoucherStateBadge state={voucher.state} />
      <Owner type={voucher.ownerType} id={voucher.ownerId} />
    </>
  );
};

/** What it gives and until when, then marking it used or cancelling it while it can be. */
export const VoucherSummary = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const { data: voucher } = useVoucher(contentId);
  const gives = useVoucherGives(voucher ? [voucher] : []);
  const endOf = useVoucherEnd();

  if (!voucher) return null;

  const end = endOf(voucher);

  return (
    <>
      <RecordFacts
        facts={[
          { label: t('voucher-gives', 'What it gives'), value: gives(voucher) },
          {
            label: t('voucher-expires', 'Expires'),
            value: end.day,
            tone: end.soon ? 'warning' : undefined,
          },
        ]}
      />
      <VoucherNext voucher={voucher} />
    </>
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
        <IconDots />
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

/** The Detail tab: the voucher's terms, the sales it is on and its history. */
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
    </>
  );
};
