import {
  IconBoxMultiple,
  IconBuildingStore,
  IconChevronLeft,
  IconLayoutKanban,
  IconMapPin,
  IconPackages,
  IconPercentage,
  IconReceiptTax,
  IconSitemap,
} from '@tabler/icons-react';
import { AppLayout, NavigationMenuLinkItem, Sidebar } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link, Navigate, Route, Routes } from 'react-router-dom';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import { BoardsPage } from '@/pipelines/BoardsPage.tsx';
import { EbarimtGeneralPage } from '@/ebarimt/settings/GeneralSettings.tsx';
import { GroupPage } from '@/ebarimt/settings/GroupPage.tsx';
import { GroupsPage } from '@/ebarimt/settings/GroupsPage.tsx';
import { RulePage } from '@/ebarimt/settings/RulePage.tsx';
import { StageConfigPage } from '@/ebarimt/settings/StageConfigPage.tsx';
import { RulesPage } from '@/ebarimt/settings/RulesPage.tsx';
import { StageConfigsPage } from '@/ebarimt/settings/StageConfigsPage.tsx';
import { PipelinePage } from '@/pipelines/PipelinePage.tsx';
import { PlacePage } from '@/places/PlacePage.tsx';
import { PlacesPage } from '@/places/PlacesPage.tsx';
import { PosListPage } from '@/pos/settings/PosListPage.tsx';
import { PosPage } from '@/pos/settings/PosPage.tsx';
import { TeamPage } from '@/teams/TeamPage.tsx';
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
            </Sidebar.Menu>
          </Sidebar.GroupContent>
        </Sidebar.Group>
        {me.sees('ebarimt.view') && (
          <Sidebar.Group>
            <Sidebar.GroupLabel>{t('ebarimt', 'eBarimt')}</Sidebar.GroupLabel>
            <Sidebar.GroupContent>
              <Sidebar.Menu>
                <NavigationMenuLinkItem
                  to={paths.settingsEbarimt}
                  name={t('general', 'General')}
                  icon={IconReceiptTax}
                />
                <NavigationMenuLinkItem
                  to={paths.settingsEbarimtStages}
                  name={t('stage-configs', 'Stages')}
                  icon={FIELD_ICONS.stage}
                />
                <NavigationMenuLinkItem
                  to={paths.settingsEbarimtRules}
                  name={t('tax-rules', 'Tax rules')}
                  icon={IconPercentage}
                />
                <NavigationMenuLinkItem
                  to={paths.settingsEbarimtGroups}
                  name={t('product-groups', 'Product groups')}
                  icon={IconBoxMultiple}
                />
              </Sidebar.Menu>
            </Sidebar.GroupContent>
          </Sidebar.Group>
        )}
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
        <Route path="teams/:kind/:id" element={<TeamPage />} />
        <Route path="teams" element={<Navigate to={paths.settingsTeams('department')} replace />} />
        <Route path="places" element={<PlacesPage />} />
        <Route path="places/:id" element={<PlacePage />} />
        <Route path="ebarimt/general" element={<EbarimtGeneralPage />} />
        <Route path="ebarimt/stages" element={<StageConfigsPage />} />
        <Route path="ebarimt/stages/:id" element={<StageConfigPage />} />
        <Route path="ebarimt/rules" element={<RulesPage />} />
        <Route path="ebarimt/rules/:id" element={<RulePage />} />
        <Route path="ebarimt/groups" element={<GroupsPage />} />
        <Route path="ebarimt/groups/:id" element={<GroupPage />} />
        <Route path="ebarimt" element={<Navigate to={paths.settingsEbarimt} replace />} />
        <Route path="*" element={<Navigate to={paths.settingsBoards} replace />} />
      </Routes>
    </AppLayout>
  );
};
