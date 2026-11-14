import {
  IconBuildingStore,
  IconChevronLeft,
  IconLayoutKanban,
  IconReceiptTax,
  IconSitemap,
} from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { paths } from '../layout/paths.ts';
import { useMe } from '../lib/me.ts';
import { BoardsPage } from './BoardsPage.tsx';
import { EbarimtSettingsPage } from './ebarimt/EbarimtSettingsPage.tsx';
import { PipelinePage } from './PipelinePage.tsx';
import { PosListPage } from './pos/PosListPage.tsx';
import { PosPage } from './pos/PosPage.tsx';
import { TeamsPage } from './teams/TeamsPage.tsx';

/** As core's own apps keep settings: their own sidebar, with the way back on top. */
const SettingsSidebar = () => {
  const { t } = useTranslation('sales');
  const me = useMe();

  return (
    <>
      <Sidebar.Header className="px-2 pt-0 pb-1">
        <Sidebar.Menu>
          <Sidebar.MenuItem>
            <Sidebar.MenuButton render={<Link to={paths.deals} />}>
              <IconChevronLeft />
              <span>{t('exit-settings', 'Exit settings')}</span>
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        </Sidebar.Menu>
      </Sidebar.Header>
      <Sidebar.Content className="styled-scroll gap-1">
        <Sidebar.Group>
          <Sidebar.GroupContent>
            <Sidebar.Menu>
              <NavigationMenuLinkItem
                pathPrefix="sales/settings"
                path="boards"
                name={t('boards-pipelines', 'Boards and pipelines')}
                icon={IconLayoutKanban}
              />
              <NavigationMenuLinkItem
                pathPrefix="sales/settings"
                path="pos"
                name={t('point-of-sale', 'Point of sale')}
                icon={IconBuildingStore}
              />
              <NavigationMenuLinkItem
                pathPrefix="sales/settings"
                path="teams"
                name={t('departments-branches', 'Departments and branches')}
                icon={IconSitemap}
              />
              {me.sees('ebarimt.view') && (
                <NavigationMenuLinkItem
                  pathPrefix="sales/settings"
                  path="ebarimt"
                  name={t('ebarimt', 'eBarimt')}
                  icon={IconReceiptTax}
                />
              )}
            </Sidebar.Menu>
          </Sidebar.GroupContent>
        </Sidebar.Group>
      </Sidebar.Content>
    </>
  );
};

export const SettingsRoutes = () => {
  const { t } = useTranslation('sales');

  return (
    <AppLayout
      id="sales-settings"
      title={t('sales-settings', 'Sales settings')}
      sidebar={<SettingsSidebar />}
    >
      <Routes>
        <Route path="boards" element={<BoardsPage />} />
        <Route path="pipelines/:pipelineId" element={<PipelinePage />} />
        <Route path="pos" element={<PosListPage />} />
        <Route path="pos/:posId" element={<PosPage />} />
        <Route path="teams" element={<TeamsPage />} />
        <Route path="ebarimt" element={<EbarimtSettingsPage />} />
        <Route path="*" element={<Navigate to={paths.settingsBoards} replace />} />
      </Routes>
    </AppLayout>
  );
};
