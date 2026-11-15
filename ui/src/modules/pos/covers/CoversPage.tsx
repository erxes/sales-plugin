import { IconCashRegister } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { DateRangeMenu, DateRangeValue } from '~/components/DateRangeMenu.tsx';
import { MembersMenu, MembersValue } from '~/components/filterMenus.tsx';
import { ListFilter } from '~/components/ListFilter.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { usePanel } from '~/lib/panel.ts';
import { orpc } from '~/orpc.ts';
import { PosHeader } from '@/pos/PosHeader.tsx';
import { CoverSheet } from './CoverSheet.tsx';
import { CoversTable } from './CoversTable.tsx';
import { useCoverFilters } from './useCoverFilters.ts';

/** The shift end and the cashier; covers have no text to search. */
const CoversFilter = () => {
  const { t } = useTranslation('sales');

  return (
    <ListFilter
      id="sales-covers-filter"
      search={false}
      fields={[
        {
          key: 'date',
          label: t('shift-end', 'Shift end'),
          icon: FIELD_ICONS.closeDate,
          menu: <DateRangeMenu filterKey="date" />,
          value: <DateRangeValue filterKey="date" />,
        },
        {
          key: 'cashier',
          label: t('cashier', 'Cashier'),
          icon: FIELD_ICONS.cashier,
          menu: <MembersMenu filterKey="cashier" />,
          value: <MembersValue filterKey="cashier" />,
        },
      ]}
    />
  );
};

/** `/sales/pos/:posId/covers`: the cash-ups a POS sent, by shift end and cashier. */
export const CoversPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();
  const { filters, filtered } = useCoverFilters();
  const panel = usePanel('cover');
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));

  return (
    <PageContainer>
      <PosHeader posId={posId} name={pos.data?.name} page={t('covers', 'Covers')} />
      <CoversFilter />
      <CoversTable
        posId={posId}
        filters={filters}
        filtered={filtered}
        onOpen={panel.open}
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
      {panel.openId && (
        <CoverSheet
          key={panel.openId}
          id={panel.openId}
          paymentTypes={pos.data?.paymentTypes ?? []}
          onClose={panel.close}
        />
      )}
    </PageContainer>
  );
};
