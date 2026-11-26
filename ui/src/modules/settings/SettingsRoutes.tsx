import {
  IconBoxMultiple,
  IconBuildingBank,
  IconBuildingStore,
  IconCalendarRepeat,
  IconChevronLeft,
  IconCoins,
  IconDiscount,
  IconGiftCard,
  IconLayoutKanban,
  IconPackages,
  IconPercentage,
  IconReceiptTax,
  IconStairsUp,
  IconSitemap,
  IconWallet,
  IconTicket,
  IconTruckDelivery,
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
import { RunsPage } from '@/loyalty/settings/RunsPage.tsx';
import { WalletPage } from '@/loyalty/settings/WalletPage.tsx';
import { WalletsPage } from '@/loyalty/settings/WalletsPage.tsx';
import { CampaignPage } from '@/loyalty/coupons/settings/CampaignPage.tsx';
import { CampaignsPage } from '@/loyalty/coupons/settings/CampaignsPage.tsx';
import { TierRulesPage } from '@/loyalty/scores/settings/TierRulesPage.tsx';
import { ScoreCampaignPage } from '@/loyalty/scores/settings/ScoreCampaignPage.tsx';
import { ScoreCampaignsPage } from '@/loyalty/scores/settings/ScoreCampaignsPage.tsx';
import { VoucherCampaignPage } from '@/loyalty/vouchers/settings/VoucherCampaignPage.tsx';
import { VoucherCampaignsPage } from '@/loyalty/vouchers/settings/VoucherCampaignsPage.tsx';
import { PapaAccountPage } from '@/papa/PapaAccountPage.tsx';
import { PlacePage } from '@/places/PlacePage.tsx';
import { PlacesPage } from '@/places/PlacesPage.tsx';
import { PlanPage } from '@/pricing/PlanPage.tsx';
import { PlansPage } from '@/pricing/PlansPage.tsx';
import { PosListPage } from '@/pos/settings/PosListPage.tsx';
import { PosPage } from '@/pos/settings/PosPage.tsx';
import { ErkhetGeneralPage } from '@/erkhet/settings/GeneralPage.tsx';
import { ErkhetPosListPage } from '@/erkhet/settings/PosListPage.tsx';
import { ErkhetPosPage } from '@/erkhet/settings/PosPage.tsx';
import { ErkhetStagePage } from '@/erkhet/settings/StagePage.tsx';
import { ErkhetStagesPage } from '@/erkhet/settings/StagesPage.tsx';

/** Erkhet's settings: the connection, the stages that send deals, the POS that send orders. */
const ErkhetSettingsGroup = () => {
  const { t } = useTranslation('sales');

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>{t('erkhet', 'Erkhet')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          <NavigationMenuLinkItem
            to={paths.settingsErkhet}
            name={t('general', 'General')}
            icon={IconBuildingBank}
          />
          <NavigationMenuLinkItem
            to={paths.settingsErkhetStages}
            name={t('stage-configs', 'Stages')}
            icon={FIELD_ICONS.stage}
          />
          <NavigationMenuLinkItem
            to={paths.settingsErkhetPosList}
            name={t('pos-list', 'POS')}
            icon={IconBuildingStore}
          />
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

/**
 * Loyalty's settings, in the order a program is set up: wallets, the campaigns that earn into
 * them, the deal stages that set tiers, coupon and voucher campaigns, and the runs that expire
 * and reset.
 */
const LoyaltySettingsGroup = () => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const wallets = me.sees('loyalty.view') || me.sees('loyalty_wallet.manage');

  return (
    <Sidebar.Group>
      <Sidebar.GroupLabel>{t('loyalty', 'Loyalty')}</Sidebar.GroupLabel>
      <Sidebar.GroupContent>
        <Sidebar.Menu>
          {wallets && (
            <>
              <NavigationMenuLinkItem
                to={paths.settingsLoyaltyWallets}
                name={t('wallets', 'Wallets')}
                icon={IconWallet}
              />
              <NavigationMenuLinkItem
                to={paths.settingsScoreCampaigns}
                name={t('score-campaigns', 'Score campaigns')}
                icon={IconCoins}
              />
              <NavigationMenuLinkItem
                to={paths.settingsTierRules}
                name={t('tier-rules', 'Tiers by deal amount')}
                icon={IconStairsUp}
              />
            </>
          )}
          {me.sees('coupon.view') && (
            <NavigationMenuLinkItem
              to={paths.settingsCouponCampaigns}
              name={t('coupon-campaigns', 'Coupon campaigns')}
              icon={IconTicket}
            />
          )}
          {me.sees('voucher.view') && (
            <NavigationMenuLinkItem
              to={paths.settingsVoucherCampaigns}
              name={t('voucher-campaigns', 'Voucher campaigns')}
              icon={IconGiftCard}
            />
          )}
          {wallets && (
            <NavigationMenuLinkItem
              to={paths.settingsLoyaltyRuns}
              name={t('period-runs', 'Period runs')}
              icon={IconCalendarRepeat}
            />
          )}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

/** The pipelines, POS, structure, product places and pricing every sales team sets up. */
const SalesSettingsGroup = () => {
  const { t } = useTranslation('sales');
  const me = useMe();

  return (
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
          {/* Core keeps branches and departments; sales reads its copy (api/src/modules/teams). */}
          <NavigationMenuLinkItem
            to={paths.coreStructure}
            name={t('branches-departments', 'Branches and departments')}
            icon={IconSitemap}
          />
          <NavigationMenuLinkItem
            to="/sales/settings/places"
            name={t('product-places', 'Product places')}
            icon={IconPackages}
          />
          {me.sees('papa.view') && (
            <NavigationMenuLinkItem
              to={paths.settingsPapa}
              name={t('papa', 'Papa delivery')}
              icon={IconTruckDelivery}
            />
          )}
          {me.sees('pricing.view') && (
            <NavigationMenuLinkItem
              to={paths.settingsPricing}
              name={t('pricing', 'Pricing')}
              icon={IconDiscount}
            />
          )}
        </Sidebar.Menu>
      </Sidebar.GroupContent>
    </Sidebar.Group>
  );
};

/** eBarimt's settings: the connection, the stages that issue receipts, tax rules and product groups. */
const EbarimtSettingsGroup = () => {
  const { t } = useTranslation('sales');

  return (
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
  );
};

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
        <SalesSettingsGroup />
        {me.sees('ebarimt.view') && <EbarimtSettingsGroup />}
        {me.sees('erkhet.view') && <ErkhetSettingsGroup />}
        {(me.sees('loyalty.view') ||
          me.sees('loyalty_wallet.manage') ||
          me.sees('coupon.view') ||
          me.sees('voucher.view')) && <LoyaltySettingsGroup />}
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
        <Route path="papa" element={<PapaAccountPage />} />
        <Route path="places" element={<PlacesPage />} />
        <Route path="places/:id" element={<PlacePage />} />
        <Route path="pricing" element={<PlansPage />} />
        <Route path="pricing/:id" element={<PlanPage />} />
        <Route path="ebarimt/general" element={<EbarimtGeneralPage />} />
        <Route path="ebarimt/stages" element={<StageConfigsPage />} />
        <Route path="ebarimt/stages/:id" element={<StageConfigPage />} />
        <Route path="ebarimt/rules" element={<RulesPage />} />
        <Route path="ebarimt/rules/:id" element={<RulePage />} />
        <Route path="ebarimt/groups" element={<GroupsPage />} />
        <Route path="ebarimt/groups/:id" element={<GroupPage />} />
        <Route path="erkhet/general" element={<ErkhetGeneralPage />} />
        <Route path="erkhet/stages" element={<ErkhetStagesPage />} />
        <Route path="erkhet/stages/:id" element={<ErkhetStagePage />} />
        <Route path="erkhet/pos" element={<ErkhetPosListPage />} />
        <Route path="erkhet/pos/:id" element={<ErkhetPosPage />} />
        <Route path="loyalty/wallets" element={<WalletsPage />} />
        <Route path="loyalty/wallets/:id" element={<WalletPage />} />
        <Route path="loyalty/runs" element={<RunsPage />} />
        <Route path="loyalty/scores" element={<ScoreCampaignsPage />} />
        <Route path="loyalty/scores/:id" element={<ScoreCampaignPage />} />
        <Route path="loyalty/tier-rules" element={<TierRulesPage />} />
        <Route path="loyalty/coupons" element={<CampaignsPage />} />
        <Route path="loyalty/coupons/:id" element={<CampaignPage />} />
        <Route path="loyalty/vouchers" element={<VoucherCampaignsPage />} />
        <Route path="loyalty/vouchers/:id" element={<VoucherCampaignPage />} />
        <Route path="erkhet" element={<Navigate to={paths.settingsErkhet} replace />} />
        <Route path="ebarimt" element={<Navigate to={paths.settingsEbarimt} replace />} />
        <Route path="*" element={<Navigate to={paths.settingsBoards} replace />} />
      </Routes>
    </AppLayout>
  );
};
