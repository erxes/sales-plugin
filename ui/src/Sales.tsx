import { IconSettings } from '@tabler/icons-react';
import { AppLayout, AppLayoutFooterLink, RecordPage } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes, useParams } from 'react-router-dom';
import { DealsPage } from '@/deals/DealsPage.tsx';
import { AccountsPage } from '@/loyalty/accounts/AccountsPage.tsx';
import { OverviewPage } from '@/loyalty/overview/OverviewPage.tsx';
import { LOYALTY_ACCOUNT_TYPE } from '@/loyalty/record/accountRecord.ts';
import { DEAL_TYPE } from '@/deals/record/dealRecord.ts';
import { CouponsPage } from '@/loyalty/coupons/CouponsPage.tsx';
import { VOUCHER_TYPE } from '@/loyalty/vouchers/record/voucherRecord.ts';
import { VouchersPage } from '@/loyalty/vouchers/VouchersPage.tsx';
import { AssignmentPage } from '@/loyalty/assignments/AssignmentPage.tsx';
import { AssignmentsPage } from '@/loyalty/assignments/AssignmentsPage.tsx';
import { InsightsPage } from '@/loyalty/points/InsightsPage.tsx';
import { PointsPage } from '@/loyalty/points/PointsPage.tsx';
import { ReceiptsPage } from '@/ebarimt/receipts/ReceiptsPage.tsx';
import { SyncHistoryPage } from '@/erkhet/history/SyncHistoryPage.tsx';
import { RemaindersPage } from '@/erkhet/RemaindersPage.tsx';
import { paths } from '~/layout/paths.ts';
import { SalesSidebar } from '~/layout/SalesSidebar.tsx';
import { CoversPage } from '@/pos/covers/CoversPage.tsx';
import { OrdersPage } from '@/pos/orders/OrdersPage.tsx';
import { coverPath, orderPath, POS_COVER_TYPE, POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';
import { BuyersPage } from '@/pos/reports/BuyersPage.tsx';
import { ProductSalesPage } from '@/pos/reports/ProductSalesPage.tsx';
import { SoldLinesPage } from '@/pos/reports/SoldLinesPage.tsx';
import { SummaryPage } from '@/pos/reports/SummaryPage.tsx';
import { DeliveriesPage } from '@/papa/DeliveriesPage.tsx';
import { SettingsRoutes } from '@/settings/SettingsRoutes.tsx';
import { registerTranslations } from '~/i18n/i18n.ts';
import { addSalesStyles } from '~/pluginStyles.ts';

addSalesStyles();

registerTranslations();

/**
 * A record on its own page, where its panel's expand button leads: core draws it full size.
 * Closing it goes back to `listPath`, else to the plugin's first page.
 */
const RecordRoute = ({ contentType, listPath }: { contentType: string; listPath?: string }) => (
  <RecordPage contentType={contentType} contentId={useParams().id ?? ''} listPath={listPath} />
);

/** An old erxes address of a record (`/sales/orders/:id`): its page now. */
const MovedRecord = ({ to }: { to: (id: string) => string }) => (
  <Navigate to={to(useParams().id ?? '')} replace />
);

const MainRoutes = () => {
  const { t } = useTranslation('sales');

  return (
    <AppLayout
      id="sales"
      title={t('sales', 'Sales')}
      sidebar={<SalesSidebar />}
      footer={
        <AppLayoutFooterLink
          to={paths.settingsBoards}
          name={t('settings', 'Settings')}
          icon={IconSettings}
        />
      }
    >
      <Routes>
        <Route path="deals/:pipelineId?" element={<DealsPage />} />
        <Route path="deal/:id" element={<RecordRoute contentType={DEAL_TYPE} />} />
        <Route path="pos/order/:id" element={<RecordRoute contentType={POS_ORDER_TYPE} />} />
        <Route path="pos/cover/:id" element={<RecordRoute contentType={POS_COVER_TYPE} />} />
        <Route path="pos/:posId/orders" element={<OrdersPage />} />
        <Route path="pos/:posId/covers" element={<CoversPage />} />
        <Route path="pos/:posId/products" element={<ProductSalesPage />} />
        <Route path="pos/:posId/lines" element={<SoldLinesPage />} />
        <Route path="pos/:posId/summary" element={<SummaryPage />} />
        <Route path="pos/:posId/buyers" element={<BuyersPage />} />
        <Route path="pos/:posId/deliveries" element={<DeliveriesPage />} />
        <Route path="orders/:id" element={<MovedRecord to={orderPath} />} />
        <Route path="covers/:id" element={<MovedRecord to={coverPath} />} />
        <Route path="ebarimt/receipts" element={<ReceiptsPage />} />
        <Route path="erkhet/history" element={<SyncHistoryPage />} />
        <Route path="erkhet/remainders" element={<RemaindersPage />} />
        <Route path="loyalty/overview" element={<OverviewPage />} />
        <Route path="loyalty/accounts" element={<AccountsPage />} />
        <Route
          path="loyalty/account/:id"
          element={<RecordRoute contentType={LOYALTY_ACCOUNT_TYPE} />}
        />
        <Route path="loyalty/coupons" element={<CouponsPage />} />
        <Route path="loyalty/vouchers" element={<VouchersPage />} />
        <Route
          path="loyalty/voucher/:id"
          element={<RecordRoute contentType={VOUCHER_TYPE} listPath={paths.vouchers} />}
        />
        <Route path="loyalty/assignments" element={<AssignmentsPage />} />
        <Route path="loyalty/assignments/:id" element={<AssignmentPage />} />
        <Route path="loyalty/points/deals" element={<PointsPage source="deal" />} />
        <Route path="loyalty/points/pos" element={<PointsPage source="pos_order" />} />
        <Route path="loyalty/insights/deals" element={<InsightsPage source="deal" />} />
        <Route path="loyalty/insights/pos" element={<InsightsPage source="pos_order" />} />
        <Route path="*" element={<Navigate to={paths.deals} replace />} />
      </Routes>
    </AppLayout>
  );
};

/** The page module web renders under `/sales/*` (loaded as `sales_ui/sales`). */
export const Sales = () => (
  <Routes>
    <Route path="settings/*" element={<SettingsRoutes />} />
    <Route path="*" element={<MainRoutes />} />
  </Routes>
);
