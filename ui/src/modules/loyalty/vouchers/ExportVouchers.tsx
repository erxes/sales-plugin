import { IconDownload } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, toAmountInput, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useOrgCurrency } from '~/lib/people.ts';
import type { ListParams } from '~/lib/types.ts';
import { client } from '~/orpc.ts';
import { download, toCsv } from '@/deals/dealsCsv.ts';
import { useLoyaltyLabels } from '@/loyalty/labels.ts';
import { useVoucherLabels, type Voucher } from './labels.ts';

const PAGE = 1000;

/** At most this many vouchers in one file. */
const MAX_PAGES = 50;

/** Every voucher the filters match, a page at a time. */
const allVouchers = async (filters: ListParams, cursor?: string, page = 0): Promise<Voucher[]> => {
  const { items, nextCursor } = await client.vouchers.export({ ...filters, limit: PAGE, cursor });

  if (!nextCursor || page + 1 >= MAX_PAGES) return items;

  return [...items, ...(await allVouchers(filters, nextCursor, page + 1))];
};

const iso = (date: Date | null) => date?.toISOString() ?? '';

/** A voucher's row: what it gives, amounts in the currency's main unit, whose it is, its dates. */
const useRowOf = () => {
  const labels = useVoucherLabels();
  const owners = useLoyaltyLabels();
  const currency = useOrgCurrency() ?? '';

  return (voucher: Voucher) => {
    const bonus = voucher.voucherType === 'bonus';

    return {
      Campaign: voucher.campaignTitle,
      Type: labels.type[voucher.voucherType],
      'Discount kind': voucher.kind ? labels.kind[voucher.kind] : '',
      'Discount value':
        bonus || !voucher.kind
          ? ''
          : voucher.kind === 'amount'
            ? toAmountInput(voucher.value, currency)
            : voucher.value,
      'Free product ID': voucher.bonusProductId ?? '',
      'Free units': voucher.bonusCount ?? '',
      'Free units used': bonus ? voucher.bonusUsed : '',
      'Owner type': owners.ownerType[voucher.ownerType],
      'Owner ID': voucher.ownerId,
      Status: labels.state[voucher.state],
      Source: labels.source[voucher.source],
      'Expires at': iso(voucher.expiresAt),
      'Given at': iso(voucher.createdAt),
      'Used at': iso(voucher.usedAt),
      'Cancelled at': iso(voucher.cancelledAt),
      'Cancel reason': voucher.cancelReason ?? '',
    };
  };
};

/** "Export": the vouchers the list shows, as a CSV file. */
export const ExportVouchers = ({ filters }: { filters: ListParams }) => {
  const { t } = useTranslation('sales');
  const rowOf = useRowOf();

  const run = useMutation({
    mutationFn: async () => {
      const vouchers = await allVouchers(filters);

      download('vouchers.csv', toCsv(vouchers.map(rowOf)));

      return vouchers.length;
    },
    onSuccess: (count) =>
      toast({
        title: t('voucher-exported', '{{count}} vouchers exported', {
          count,
          defaultValue_one: '{{count}} voucher exported',
        }),
      }),
    onError: (error) =>
      toast({
        variant: 'destructive',
        title: t('export-failed', 'Could not export'),
        description: error.message,
      }),
  });

  return (
    <Button variant="outline" disabled={run.isPending} onClick={() => run.mutate()}>
      <IconDownload />
      {t('export', 'Export')}
    </Button>
  );
};
