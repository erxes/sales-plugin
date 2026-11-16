import { IconReceiptTax } from '@tabler/icons-react';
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
import { usePanel } from '~/lib/panel.ts';
import { ReceiptSheet } from './ReceiptSheet.tsx';
import { ReceiptsTable } from './ReceiptsTable.tsx';
import { ReceiptTotals, receiptCount, useReceiptTotals } from './ReceiptTotals.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { CONTENT_TYPES, RECEIPT_STATUSES, useEbarimtLabels } from '@/ebarimt/labels.ts';

/** Every field the receipts narrow by; the API applies them (`api/src/modules/ebarimt/receipts.ts`). */
const useReceiptFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();

  return [
    {
      path: 'subject.status',
      label: t('status', 'Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: RECEIPT_STATUSES.map((value) => ({ value, label: labels.status[value] })),
    },
    {
      path: 'subject.contentType',
      label: t('source', 'Source'),
      type: 'select',
      icon: FIELD_ICONS.source,
      options: CONTENT_TYPES.map((value) => ({ value, label: labels.contentType[value] })),
    },
    { path: 'subject.createdAt', label: t('date', 'Date'), type: 'date', icon: FIELD_ICONS.date },
    {
      path: 'subject.number',
      label: t('number', 'Number'),
      type: 'text',
      icon: FIELD_ICONS.number,
    },
    {
      path: 'subject.customerName',
      label: t('customer', 'Customer'),
      type: 'text',
      icon: FIELD_ICONS.customer,
    },
    { path: 'subject.customerTin', label: t('tin', 'TIN'), type: 'text', icon: FIELD_ICONS.tax },
    {
      path: 'subject.totalAmount',
      label: t('amount', 'Amount'),
      type: 'number',
      icon: FIELD_ICONS.amount,
    },
  ];
};

/** `/sales/ebarimt/receipts`: every tax receipt, with totals and one opened in the side panel. */
export const ReceiptsPage = () => {
  const { t } = useTranslation('sales');
  const filters = useListFilterParams();
  const panel = usePanel('receipt');
  const totals = useReceiptTotals(filters);

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('ebarimt', 'eBarimt'), icon: IconReceiptTax },
              { label: t('receipts', 'Receipts') },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ViewBar recordType="sales:ebarimt_receipt" allLabel={t('all-receipts', 'All receipts')}>
        <ListFilter
          id="sales-receipts"
          recordType="sales:ebarimt_receipt"
          fields={useReceiptFields()}
          totalCount={totals.data ? receiptCount(totals.data) : undefined}
        />
      </ViewBar>
      <ReceiptsTable
        filters={filters}
        filtered={Boolean(filters.filter || filters.search)}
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
