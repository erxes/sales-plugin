import {
  IconBuildingStore,
  IconChevronLeft,
  IconLayoutKanban,
  IconMapPin,
  IconPackages,
  IconReceiptTax,
  IconSitemap,
} from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { BoardsPage } from '@/pipelines/BoardsPage.tsx';
import { EbarimtSettingsPage } from '@/ebarimt/settings/EbarimtSettingsPage.tsx';
import { PipelinePage } from '@/pipelines/PipelinePage.tsx';
import { PlacesPage } from '@/places/PlacesPage.tsx';
import { PosListPage } from '@/pos/settings/PosListPage.tsx';
import { PosPage } from '@/pos/settings/PosPage.tsx';
import { TeamsPage } from '@/teams/TeamsPage.tsx';

/** As core's own apps keep settings: their own sidebar, with the way back on top. */
const SettingsSidebar = () => {
  const { t } = useTranslation('sales');
  const me = useMe();

  return (
    <>
      <Sidebar.Header>
        <Sidebar.Menu>
          <Sidebar.MenuItem>
            <Sidebar.MenuButton render={<Link to={paths.deals} />}>
              <IconChevronLeft />
              <span>{t('exit-settings', 'Exit settings')}</span>
            </Sidebar.MenuButton>
          </Sidebar.MenuItem>
        </Sidebar.Menu>
      </Sidebar.Header>
      <Sidebar.Content>
        <Sidebar.Group>
          <Sidebar.GroupContent>
            <Sidebar.Menu>
              <NavigationMenuLinkItem
                to="/sales/settings/boards"
                name={t('boards-pipelines', 'Boards and pipelines')}
                icon={IconLayoutKanban}
              />
              <NavigationMenuLinkItem
                to="/sales/settings/pos"
                name={t('point-of-sale', 'Point of sale')}
                icon={IconBuildingStore}
              />
              <NavigationMenuLinkItem
                to={paths.settingsTeams('department')}
                name={t('departments', 'Departments')}
                icon={IconSitemap}
              />
              <NavigationMenuLinkItem
                to={paths.settingsTeams('branch')}
                name={t('branches', 'Branches')}
                icon={IconMapPin}
              />
              <NavigationMenuLinkItem
                to="/sales/settings/places"
                name={t('product-places', 'Product places')}
                icon={IconPackages}
              />
              {me.sees('ebarimt.view') && (
                <NavigationMenuLinkItem
                  to="/sales/settings/ebarimt"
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
        <Route path="teams/:kind" element={<TeamsPage />} />
        <Route path="teams" element={<Navigate to={paths.settingsTeams('department')} replace />} />
        <Route path="places" element={<PlacesPage />} />
        <Route path="ebarimt" element={<EbarimtSettingsPage />} />
        <Route path="*" element={<Navigate to={paths.settingsBoards} replace />} />
      </Routes>
    </AppLayout>
  );
};
