import { IconSettings } from '@tabler/icons-react';
import { addPluginStyles, AppLayout, AppLayoutFooterLink } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Navigate, Route, Routes } from 'react-router-dom';
import { DealsPage } from './deals/DealsPage.tsx';
import { ReceiptsPage } from './ebarimt/receipts/ReceiptsPage.tsx';
import { paths } from './layout/paths.ts';
import { SalesSidebar } from './layout/SalesSidebar.tsx';
import { CoversPage } from './pos/covers/CoversPage.tsx';
import { OrdersPage } from './pos/orders/OrdersPage.tsx';
import { PLUGIN } from './orpc.ts';
import { SettingsRoutes } from './settings/SettingsRoutes.tsx';
import css from './styles.css?inline';

addPluginStyles(PLUGIN, css);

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
        <Route path="pos/:posId/orders" element={<OrdersPage />} />
        <Route path="pos/:posId/covers" element={<CoversPage />} />
        <Route path="ebarimt/receipts" element={<ReceiptsPage />} />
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
