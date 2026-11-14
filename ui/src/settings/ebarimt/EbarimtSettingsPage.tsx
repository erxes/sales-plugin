import { PageContainer, PageHeader, Tabs } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { isOneOf } from '../../ebarimt/labels.ts';
import { GeneralSettings } from './GeneralSettings.tsx';
import { Groups } from './Groups.tsx';
import { Rules } from './Rules.tsx';
import { StageConfigs } from './StageConfigs.tsx';

const TABS = ['general', 'stages', 'rules', 'groups'] as const;

type Tab = (typeof TABS)[number];

/** `/sales/settings/ebarimt?tab=`: the connection, the stages that issue, tax rules and product groups. */
export const EbarimtSettingsPage = () => {
  const { t } = useTranslation('sales');
  const [params, setParams] = useSearchParams();
  const asked = params.get('tab');
  const tab: Tab = isOneOf(TABS, asked) ? asked : 'general';

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <h1 className="text-sm font-semibold">{t('ebarimt', 'eBarimt')}</h1>
        </PageHeader.Start>
      </PageHeader>
      <Tabs
        value={tab}
        onValueChange={(next: Tab) => setParams({ tab: next }, { replace: true })}
        className="flex min-h-0 flex-1 flex-col"
      >
        <span className="px-6">
          <Tabs.List variant="underline">
            <Tabs.Trigger value="general">{t('general', 'General')}</Tabs.Trigger>
            <Tabs.Trigger value="stages">{t('stage-configs', 'Stages')}</Tabs.Trigger>
            <Tabs.Trigger value="rules">{t('tax-rules', 'Tax rules')}</Tabs.Trigger>
            <Tabs.Trigger value="groups">{t('product-groups', 'Product groups')}</Tabs.Trigger>
          </Tabs.List>
        </span>
        <div className="styled-scroll min-h-0 flex-1 overflow-y-auto p-6">
          <Tabs.Content value="general">
            <GeneralSettings />
          </Tabs.Content>
          <Tabs.Content value="stages">
            <StageConfigs />
          </Tabs.Content>
          <Tabs.Content value="rules">
            <Rules />
          </Tabs.Content>
          <Tabs.Content value="groups">
            <Groups />
          </Tabs.Content>
        </div>
      </Tabs>
    </PageContainer>
  );
};
