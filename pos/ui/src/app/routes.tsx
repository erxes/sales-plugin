import { Outlet, Route, Routes } from 'react-router';
import { CheckAuth } from '@/modules/auth/checkAuth';
import { Configs } from '@/modules/auth/configs';
import { CoverDetailPage } from '@/modules/cover/CoverDetailPage';
import { CoverPage } from '@/modules/cover/CoverPage';
import { ExtendedPage } from '@/modules/extended/ExtendedPage';
import { HistoryPage } from '@/modules/history/HistoryPage';
import { OrderLogsPage } from '@/modules/logs/OrderLogsPage';
import { ProgressPage } from '@/modules/progress/ProgressPage';
import { ReceiptPage } from '@/modules/receipt/Receipt';
import { ReportPage } from '@/modules/report/ReportPage';
import { SettingsPage } from '@/modules/settings/SettingsPage';
import { AppSidebar } from '@/modules/sidebar/AppSidebar';
import { WaitingPage } from '@/modules/waiting/WaitingPage';
import { IndexPage } from './IndexPage';

/**
 * The till's own pages, beside erxes 3.0's app sidebar: every one needs the hub set up and a
 * cashier signed in.
 */
const MainLayout = () => (
  <Configs>
    <CheckAuth>
      <div className="flex h-screen">
        <AppSidebar />
        <div className="relative flex min-w-0 flex-1 flex-col">
          <Outlet />
        </div>
      </div>
    </CheckAuth>
  </Configs>
);

/** Printouts: the bare receipt, in the frame the till prints. */
const ReceiptLayout = () => (
  <Configs>
    <CheckAuth>
      <Outlet />
    </CheckAuth>
  </Configs>
);

export const AppRoutes = () => (
  <Routes>
    <Route element={<MainLayout />}>
      <Route index element={<IndexPage />} />
      <Route path="history" element={<HistoryPage />} />
      <Route path="progress" element={<ProgressPage />} />
      <Route path="waiting" element={<WaitingPage />} />
      <Route path="extended" element={<ExtendedPage />} />
      <Route path="order-logs" element={<OrderLogsPage />} />
      <Route path="cover" element={<CoverPage />} />
      <Route path="cover/detail" element={<CoverDetailPage />} />
      <Route path="report" element={<ReportPage />} />
      <Route path="settings" element={<SettingsPage />} />
    </Route>
    <Route path="reciept" element={<ReceiptLayout />}>
      <Route path="ebarimt" element={<ReceiptPage kind="ebarimt" />} />
      <Route path="progress" element={<ReceiptPage kind="progress" />} />
    </Route>
  </Routes>
);
