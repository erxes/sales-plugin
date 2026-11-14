import { PageHeader } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ReceiptSheet } from './ReceiptSheet.tsx';
import { ReceiptsTable } from './ReceiptsTable.tsx';
import { ReceiptsToolbar } from './ReceiptsToolbar.tsx';
import { ReceiptTotals } from './ReceiptTotals.tsx';
import { useReceiptFilters } from './useReceiptFilters.ts';

/** `/sales/ebarimt/receipts`: every tax receipt, with totals and one opened in a sheet. */
export const ReceiptsPage = () => {
  const { t } = useTranslation('sales');
  const state = useReceiptFilters();

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <PageHeader>
        <PageHeader.Start>
          <h1 className="truncate text-sm font-semibold">
            {t('ebarimt-receipts', 'eBarimt receipts')}
          </h1>
        </PageHeader.Start>
      </PageHeader>
      <ReceiptsToolbar state={state} />
      <ReceiptTotals filters={state.filters} />
      <ReceiptsTable filters={state.filters} onOpen={(id) => state.set({ receipt: id })} />
      {state.openReceiptId && (
        <ReceiptSheet
          key={state.openReceiptId}
          id={state.openReceiptId}
          onClose={() => state.set({ receipt: null })}
        />
      )}
    </div>
  );
};
