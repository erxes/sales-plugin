import { IconReceiptTax } from '@tabler/icons-react';
import { PageContainer, PageHeader } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState } from '~/components/States.tsx';
import { usePanel } from '~/lib/panel.ts';
import { ReceiptSheet } from './ReceiptSheet.tsx';
import { ReceiptsFilter } from './ReceiptsFilter.tsx';
import { ReceiptsTable } from './ReceiptsTable.tsx';
import { ReceiptTotals, receiptCount, useReceiptTotals } from './ReceiptTotals.tsx';
import { useReceiptFilters } from './useReceiptFilters.ts';

/** `/sales/ebarimt/receipts`: every tax receipt, with totals and one opened in the side panel. */
export const ReceiptsPage = () => {
  const { t } = useTranslation('sales');
  const { filters, filtered } = useReceiptFilters();
  const panel = usePanel('receipt');
  const totals = useReceiptTotals(filters);

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <PageBreadcrumb
            items={[
              { label: t('ebarimt', 'eBarimt'), icon: IconReceiptTax },
              { label: t('receipts', 'Receipts') },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ReceiptsFilter
        total={
          totals.data
            ? t('receipt-count', '{{count}} receipts', { count: receiptCount(totals.data) })
            : undefined
        }
      />
      <ReceiptsTable
        filters={filters}
        filtered={filtered}
        onOpen={panel.open}
        empty={
          <EmptyState
            icon={<IconReceiptTax />}
            title={t('no-receipts', 'No receipts yet')}
            description={t(
              'no-receipts-hint',
              'A receipt is issued when a deal enters a stage set in eBarimt settings, or a POS order is paid.',
            )}
          />
        }
      />
      {totals.data && <ReceiptTotals rows={totals.data} />}
      {panel.openId && <ReceiptSheet key={panel.openId} id={panel.openId} onClose={panel.close} />}
    </PageContainer>
  );
};
