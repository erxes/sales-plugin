import { IconTicket } from '@tabler/icons-react';
import { useInfiniteQuery, useQuery } from '@tanstack/react-query';
import {
  Badge,
  ListFilter,
  PageContainer,
  PageHeader,
  type RecordTableColumnDef,
  RecordTableInlineCell,
  type TListFilterField,
  toast,
  useListFilterParams,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { column, CursorTable, TextCell } from '~/components/CursorTable.tsx';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { noCursor } from '~/lib/useLoadMore.ts';
import { orpc } from '~/orpc.ts';
import { ExportCoupons } from './ExportCoupons.tsx';
import { GenerateCodes } from './GenerateCodes.tsx';
import { COUPON_STATUSES, type Coupon, useCouponLabels } from './labels.ts';

const PAGE = 50;

/** Every field the coupons narrow by; the API applies them (`api/src/modules/loyalty/coupons`). */
const useCouponFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const labels = useCouponLabels();
  const campaigns = useQuery(orpc.couponCampaigns.list.queryOptions({ input: { limit: 100 } }));

  return [
    {
      path: 'subject.campaignId',
      label: t('campaign', 'Campaign'),
      type: 'select',
      icon: FIELD_ICONS.labels,
      options: (campaigns.data?.items ?? []).map((campaign) => ({
        value: campaign.id,
        label: campaign.title,
      })),
    },
    {
      path: 'subject.status',
      label: t('status', 'Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: COUPON_STATUSES.map((value) => ({ value, label: labels.status[value] })),
    },
    { path: 'subject.code', label: t('code', 'Code'), type: 'text', icon: FIELD_ICONS.number },
    {
      path: 'subject.usageCount',
      label: t('coupon-uses', 'Uses'),
      type: 'number',
      icon: FIELD_ICONS.amount,
    },
    {
      path: 'subject.usageLimit',
      label: t('coupon-usage-limit', 'Usage limit'),
      type: 'number',
      icon: FIELD_ICONS.amount,
    },
    {
      path: 'subject.createdAt',
      label: t('created', 'Created'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
  ];
};

/** The code as core's chip; a click copies it for pasting into a sale. */
const CodeCell = ({ code }: { code: string }) => {
  const { t } = useTranslation('sales');

  return (
    <RecordTableInlineCell>
      <RecordTableInlineCell.Anchor
        onClick={() =>
          void navigator.clipboard
            .writeText(code)
            .then(() => toast({ title: t('copied', 'Copied'), description: code }))
        }
      >
        <span className="truncate font-mono">{code}</span>
      </RecordTableInlineCell.Anchor>
    </RecordTableInlineCell>
  );
};

const StatusCell = ({ coupon }: { coupon: Coupon }) => {
  const labels = useCouponLabels();

  return (
    <span className="flex h-8 items-center px-2">
      <Badge variant={coupon.status === 'new' ? 'success' : 'secondary'}>
        {labels.status[coupon.status]}
      </Badge>
    </span>
  );
};

const Created = ({ coupon }: { coupon: Coupon }) => (
  <TextCell>{useDates().dateTime(coupon.createdAt)}</TextCell>
);

const useColumns = (): RecordTableColumnDef<Coupon>[] => {
  const { t } = useTranslation('sales');

  return [
    column<Coupon>('name', t('code', 'Code'), FIELD_ICONS.number, 200, (coupon) => (
      <CodeCell code={coupon.code} />
    )),
    column<Coupon>('campaign', t('campaign', 'Campaign'), FIELD_ICONS.labels, 200, (coupon) => (
      <TextCell>{coupon.campaignTitle}</TextCell>
    )),
    column<Coupon>('uses', t('coupon-uses', 'Uses'), FIELD_ICONS.amount, 110, (coupon) => (
      <TextCell align="end">{`${String(coupon.usageCount)} / ${String(coupon.usageLimit)}`}</TextCell>
    )),
    column<Coupon>(
      'perCustomer',
      t('coupon-per-customer', 'Per customer'),
      FIELD_ICONS.customer,
      130,
      (coupon) => (
        <TextCell align="end">
          {coupon.redemptionLimitPerUser === null
            ? t('no-limit', 'No limit')
            : String(coupon.redemptionLimitPerUser)}
        </TextCell>
      ),
    ),
    column<Coupon>('status', t('status', 'Status'), FIELD_ICONS.status, 120, (coupon) => (
      <StatusCell coupon={coupon} />
    )),
    column<Coupon>('createdAt', t('created', 'Created'), FIELD_ICONS.date, 170, (coupon) => (
      <Created coupon={coupon} />
    )),
  ];
};

/** `/sales/loyalty/coupons`: every coupon code, with its campaign and how much it was used. */
export const CouponsPage = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const filters = useListFilterParams();
  const fields = useCouponFields();
  const columns = useColumns();

  const query = useInfiniteQuery(
    orpc.coupons.list.infiniteOptions({
      input: (cursor) => ({ ...filters, limit: PAGE, cursor }),
      initialPageParam: noCursor(),
      getNextPageParam: (page) => page.nextCursor ?? undefined,
    }),
  );

  const canGenerate = me.can('coupon.manage');

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('loyalty', 'Loyalty'), icon: IconTicket },
              { label: t('coupons', 'Coupons') },
            ]}
          />
        </PageHeader.Start>
        <PageHeader.End>
          {me.sees('coupon.export') && <ExportCoupons filters={filters} />}
          {canGenerate && <GenerateCodes />}
        </PageHeader.End>
      </PageHeader>
      <ViewBar recordType="sales:coupon" allLabel={t('all-coupons', 'All coupons')}>
        <ListFilter
          id="sales-coupons"
          recordType="sales:coupon"
          fields={fields}
          totalCount={query.data?.pages[0]?.totalCount}
        />
      </ViewBar>
      <CursorTable
        tableId="sales_coupons"
        columns={columns}
        rows={query.data?.pages.flatMap((page) => page.items) ?? []}
        loading={query.isPending}
        error={query.error}
        retry={() => void query.refetch()}
        hasNextPage={query.hasNextPage}
        fetchNextPage={() => void query.fetchNextPage()}
        filtered={Boolean(filters.filter || filters.search)}
        empty={
          <EmptyState
            icon={<IconTicket />}
            title={t('no-coupons', 'No coupons yet')}
            description={t(
              'no-coupons-hint',
              'Coupon codes come from a campaign: set one up in settings, then generate its codes here.',
            )}
            action={canGenerate && <GenerateCodes />}
          />
        }
      />
    </PageContainer>
  );
};
