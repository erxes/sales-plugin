import { memberQueries } from '@erxes/core-contract/client';
import { IconCashRegister } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import {
  ListFilter,
  PageContainer,
  type TListFilterField,
  useListFilterParams,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { orpc } from '~/orpc.ts';
import { COVER_STATUSES, useCoverStatusLabels } from '@/pos/labels.ts';
import { PosHeader } from '@/pos/PosHeader.tsx';
import { POS_COVER_TYPE } from '@/pos/record/posRecords.ts';
import { CoversTable, useCovers } from './CoversTable.tsx';

/** Every field the covers narrow by; the API applies them (`api/src/modules/pos/covers.ts`). */
const useCoverFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const statuses = useCoverStatusLabels();

  return [
    {
      path: 'subject.endAt',
      label: t('shift-end', 'Shift end'),
      type: 'date',
      icon: FIELD_ICONS.closeDate,
    },
    {
      path: 'subject.beginAt',
      label: t('shift-start', 'Shift start'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
    {
      path: 'subject.userId',
      label: t('cashier', 'Cashier'),
      type: 'member',
      icon: FIELD_ICONS.cashier,
    },
    {
      path: 'subject.status',
      label: t('status', 'Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: COVER_STATUSES.map((value) => ({ value, label: statuses[value] })),
    },
    { path: 'subject.note', label: t('note', 'Note'), type: 'text', icon: FIELD_ICONS.description },
  ];
};

/** `/sales/pos/:posId/covers`: the cash-ups a POS sent; each opens in core's panel. */
export const CoversPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();
  const { open } = useOpenRecord();
  const filters = useListFilterParams();
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));
  const covers = useCovers(posId, filters);

  return (
    <PageContainer>
      <PosHeader posId={posId} name={pos.data?.name} page={t('covers', 'Covers')} />
      <ViewBar recordType="sales:pos_cover" allLabel={t('all-covers', 'All covers')}>
        <ListFilter
          id="sales-pos-covers"
          recordType="sales:pos_cover"
          fields={useCoverFields()}
          members={memberQueries}
          totalCount={covers.data?.pages[0]?.totalCount}
        />
      </ViewBar>
      <CoversTable
        posId={posId}
        filters={filters}
        filtered={Boolean(filters.filter || filters.search)}
        onOpen={(id) => open({ contentType: POS_COVER_TYPE, contentId: id })}
        empty={
          <EmptyState
            icon={<IconCashRegister />}
            title={t('no-covers', 'No covers yet')}
            description={t(
              'no-covers-hint',
              'A cover is the cash-up a cashier sends from the POS app at the end of a shift.',
            )}
          />
        }
      />
    </PageContainer>
  );
};
