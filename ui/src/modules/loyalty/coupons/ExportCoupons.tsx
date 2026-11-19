import { IconDownload } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { ListParams } from '~/lib/types.ts';
import { client } from '~/orpc.ts';
import { download, toCsv } from '@/deals/dealsCsv.ts';
import { type Coupon, useCouponLabels } from './labels.ts';

const PAGE = 1000;

/** At most this many coupons in one file. */
const MAX_PAGES = 50;

/** Every coupon the filters match, a page at a time. */
const allCoupons = async (filters: ListParams, cursor?: string, page = 0): Promise<Coupon[]> => {
  const { items, nextCursor } = await client.coupons.export({ ...filters, limit: PAGE, cursor });

  if (!nextCursor || page + 1 >= MAX_PAGES) return items;

  return [...items, ...(await allCoupons(filters, nextCursor, page + 1))];
};

/** "Export": the coupons the list shows, as a CSV file. */
export const ExportCoupons = ({ filters }: { filters: ListParams }) => {
  const { t } = useTranslation('sales');
  const labels = useCouponLabels();

  const run = useMutation({
    mutationFn: async () => {
      const coupons = await allCoupons(filters);

      download(
        'coupons.csv',
        toCsv(
          coupons.map((coupon) => ({
            Code: coupon.code,
            Campaign: coupon.campaignTitle,
            Status: labels.status[coupon.status],
            'Usage count': coupon.usageCount,
            'Usage limit': coupon.usageLimit,
            'Limit per customer': coupon.redemptionLimitPerUser ?? '',
            'Created at': coupon.createdAt.toISOString(),
            'Updated at': coupon.updatedAt.toISOString(),
          })),
        ),
      );

      return coupons.length;
    },
    onSuccess: (count) =>
      toast({
        title: t('exported-coupons', '{{count}} coupons exported', {
          count,
          defaultValue_one: '{{count}} coupon exported',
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
