import { memberQueries } from '@erxes/core-contract/client';
import { IconCalendar, IconCalendarMonth, IconTruckDelivery } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  DisplayMenu,
  ListFilter,
  PageContainer,
  type RecordTableColumnDef,
  useFormat,
  useListDisplay,
  useMoney,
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
    column<Row>('papaCost', t('papa-fee', 'Papa fee'), FIELD_ICONS.amount, 140, (row) => (
      <TextCell align="end">{money(row.papaCost, 'MNT')}</TextCell>
    )),
  ];
};

/** `/sales/pos/:posId/deliveries`: the POS's Papa deliveries by the day or month they were sent. */
export const DeliveriesPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();

  const displays = [
    { key: 'day', label: t('by-day', 'By day'), icon: IconCalendar },
    { key: 'month', label: t('by-month', 'By month'), icon: IconCalendarMonth },
  ] as const;

  const [display] = useListDisplay(DISPLAY, displays);
  const interval = display === 'month' ? 'month' : 'day';
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));
  const report = useQuery(orpc.papa.report.queryOptions({ input: { posId, interval } }));
  const columns = useColumns();
  const money = useMoney();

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
            {t('papa-revenue', 'Orders delivered')}: {money(report.data.totals.revenue, 'MNT')}
          </span>
          <span>
            {t('papa-fee', 'Papa fee')}: {money(report.data.totals.papaCost, 'MNT')}
          </span>
        </div>
      )}
    </PageContainer>
  );
};
