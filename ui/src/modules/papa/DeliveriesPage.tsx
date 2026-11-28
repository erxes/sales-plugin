import { memberQueries } from '@erxes/core-contract/client';
import { IconCalendar, IconCalendarMonth, IconList, IconTruckDelivery } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  DisplayMenu,
  ListFilter,
  PageContainer,
  type RecordTableColumnDef,
  useFormat,
  useListDisplay,
  useMoney,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { column, CursorTable, TextCell } from '~/components/CursorTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { PapaReport } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { PosHeader } from '@/pos/PosHeader.tsx';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';
import { DeliveryList } from './DeliveryList.tsx';

const DISPLAY = 'sales-papa-deliveries';

type Row = PapaReport['rows'][number] & { id: string };

const useColumns = (): RecordTableColumnDef<Row>[] => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const money = useMoney();

  const count = (id: keyof Row, title: string) =>
    column<Row>(id, title, FIELD_ICONS.number, 110, (row) => (
      <TextCell align="end">{format.number(Number(row[id]))}</TextCell>
    ));

  return [
    column<Row>('name', t('period', 'Period'), FIELD_ICONS.date, 140, (row) => (
      <TextCell>{row.period}</TextCell>
    )),
    count('sent', t('papa-sent', 'Sent')),
    count('delivered', t('papa-delivered', 'Delivered')),
    count('inProgress', t('papa-in-progress', 'Under way')),
    count('cancelled', t('papa-step-cancelled', 'Cancelled by us')),
    count('failed', t('papa-step-failed', 'Failed')),
    column<Row>(
      'revenue',
      t('papa-revenue', 'Orders delivered'),
      FIELD_ICONS.amount,
      150,
      (row) => <TextCell align="end">{money(row.revenue, 'MNT')}</TextCell>,
    ),
    column<Row>(
      'buyerFees',
      t('papa-buyer-fees', 'Delivery fees'),
      FIELD_ICONS.amount,
      140,
      (row) => <TextCell align="end">{money(row.buyerFees, 'MNT')}</TextCell>,
    ),
    column<Row>('papaCost', t('papa-fee', 'Papa fee'), FIELD_ICONS.amount, 140, (row) => (
      <TextCell align="end">{money(row.papaCost, 'MNT')}</TextCell>
    )),
  ];
};

/** The deliveries added up by the day or month they were sent, with the totals under them. */
const DeliveryReport = ({ posId, interval }: { posId: string; interval: 'day' | 'month' }) => {
  const { t } = useTranslation('sales');
  const report = useQuery(orpc.papa.report.queryOptions({ input: { posId, interval } }));
  const columns = useColumns();
  const money = useMoney();

  return (
    <>
      <CursorTable
        tableId={`sales_papa_deliveries_${interval}`}
        columns={columns}
        rows={report.data?.rows.map((row) => ({ ...row, id: row.period })) ?? []}
        loading={report.isPending}
        error={report.error}
        retry={() => void report.refetch()}
        filtered={false}
        empty={
          <EmptyState
            icon={<IconTruckDelivery />}
            title={t('papa-no-deliveries', 'No Papa deliveries yet')}
            description={t(
              'papa-no-deliveries-hint',
              'Deliveries sent to Papa add up here by the day or month they were sent.',
            )}
          />
        }
      />
      {report.data && report.data.totals.sent > 0 && (
        <div className="flex flex-wrap gap-6 border-t px-4 py-3 text-sm">
          <span>
            {t('papa-sent', 'Sent')}: {report.data.totals.sent}
          </span>
          <span>
            {t('papa-delivered', 'Delivered')}: {report.data.totals.delivered}
          </span>
          <span>
            {t('papa-cancelled-failed', 'Cancelled or failed')}:{' '}
            {report.data.totals.cancelled + report.data.totals.failed}
          </span>
          <span>
            {t('papa-revenue', 'Orders delivered')}: {money(report.data.totals.revenue, 'MNT')}
          </span>
          <span>
            {t('papa-buyer-fees', 'Delivery fees')}: {money(report.data.totals.buyerFees, 'MNT')}
          </span>
          <span>
            {t('papa-fee', 'Papa fee')}: {money(report.data.totals.papaCost, 'MNT')}
          </span>
        </div>
      )}
    </>
  );
};

/**
 * `/sales/pos/:posId/deliveries`: the POS's Papa deliveries, one row each, or added up by the
 * day or month they were sent.
 */
export const DeliveriesPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();
  const { open } = useOpenRecord();

  const displays = [
    { key: 'list', label: t('papa-each-delivery', 'Each delivery'), icon: IconList },
    { key: 'day', label: t('by-day', 'By day'), icon: IconCalendar },
    { key: 'month', label: t('by-month', 'By month'), icon: IconCalendarMonth },
  ] as const;

  const [display] = useListDisplay(DISPLAY, displays);
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));
  // The last year's deliveries, which the filter bar counts.
  const report = useQuery(orpc.papa.report.queryOptions({ input: { posId, interval: 'month' } }));

  return (
    <PageContainer>
      <PosHeader
        posId={posId}
        name={pos.data?.name}
        page={t('papa-deliveries', 'Papa deliveries')}
      />
      <ViewBar recordType={POS_ORDER_TYPE} allLabel={t('papa-all-deliveries', 'All deliveries')}>
        <ListFilter
          id={DISPLAY}
          recordType={POS_ORDER_TYPE}
          fields={[]}
          members={memberQueries}
          totalCount={report.data?.totals.sent}
        >
          <DisplayMenu list={DISPLAY} displays={displays} />
        </ListFilter>
      </ViewBar>
      {display === 'list' ? (
        <DeliveryList
          posId={posId}
          onOpen={(orderId) => open({ contentType: POS_ORDER_TYPE, contentId: orderId })}
        />
      ) : (
        <DeliveryReport posId={posId} interval={display === 'month' ? 'month' : 'day'} />
      )}
    </PageContainer>
  );
};
