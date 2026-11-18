import { IconHistory } from '@tabler/icons-react';
import {
  ListFilter,
  PageContainer,
  PageHeader,
  type TListFilterField,
  useListFilterParams,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { usePanel } from '~/lib/panel.ts';
import { SYNC_CONTENT_TYPES, SYNC_STATUSES, useErkhetLabels } from '@/erkhet/labels.ts';
import { SyncLogSheet } from './SyncLogSheet.tsx';
import { SyncLogsTable, useSyncLogs } from './SyncLogsTable.tsx';

/** Every field the history narrows by; the API applies them (`api/src/modules/erkhet/history.ts`). */
const useSyncFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const labels = useErkhetLabels();

  return [
    {
      path: 'subject.status',
      label: t('status', 'Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: SYNC_STATUSES.map((value) => ({ value, label: labels.status[value] })),
    },
    {
      path: 'subject.contentType',
      label: t('source', 'Source'),
      type: 'select',
      icon: FIELD_ICONS.source,
      options: SYNC_CONTENT_TYPES.map((value) => ({ value, label: labels.contentType[value] })),
    },
    { path: 'subject.createdAt', label: t('date', 'Date'), type: 'date', icon: FIELD_ICONS.date },
    {
      path: 'subject.action',
      label: t('erkhet-action', 'Action'),
      type: 'text',
      icon: FIELD_ICONS.name,
    },
    {
      path: 'subject.error',
      label: t('error', 'Error'),
      type: 'text',
      icon: FIELD_ICONS.description,
    },
  ];
};

/** `/sales/erkhet/history`: what went to Erkhet, with one opened in the side panel. */
export const SyncHistoryPage = () => {
  const { t } = useTranslation('sales');
  const filters = useListFilterParams();
  const panel = usePanel('log');
  const logs = useSyncLogs(filters);

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('erkhet', 'Erkhet'), icon: IconHistory },
              { label: t('erkhet-history', 'Sync history') },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ViewBar recordType="sales:erkhet_sync" allLabel={t('all-syncs', 'All syncs')}>
        <ListFilter
          id="sales-erkhet-syncs"
          recordType="sales:erkhet_sync"
          fields={useSyncFields()}
          totalCount={logs.data?.pages[0]?.totalCount}
        />
      </ViewBar>
      <SyncLogsTable
        filters={filters}
        filtered={Boolean(filters.filter || filters.search)}
        onOpen={panel.open}
        empty={
          <EmptyState
            icon={<IconHistory />}
            title={t('no-syncs', 'Nothing sent to Erkhet yet')}
            description={t(
              'no-syncs-hint',
              'A deal entering a stage set in Erkhet settings, a paid POS order, or a coded product or contact is sent here.',
            )}
          />
        }
      />
      {panel.openId && <SyncLogSheet key={panel.openId} id={panel.openId} onClose={panel.close} />}
    </PageContainer>
  );
};
