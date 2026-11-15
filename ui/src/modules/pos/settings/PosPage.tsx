import { IconBuildingStore } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PageContainer, Tabs } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { SettingsHeader } from '~/components/SettingsTable.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import type { PosDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { ClientToken } from './ClientToken.tsx';
import { PosForm } from './PosForm.tsx';
import { ProductGroupsEditor } from './ProductGroupsEditor.tsx';
import { SlotsEditor } from './SlotsEditor.tsx';

/**
 * The POS is a record big enough for its own page: its settings, menu, tables
 * and token are tabs, as a record's related lists are, and each saves on its own,
 * so each tab keeps its Save rather than one in the header.
 */
const Sections = ({ pos }: { pos: PosDetail }) => {
  const { t } = useTranslation('sales');

  return (
    <div className="mx-auto w-full max-w-2xl p-6">
      <Tabs defaultValue="settings">
        <Tabs.List className="mb-4">
          <Tabs.Trigger value="settings">{t('settings', 'Settings')}</Tabs.Trigger>
          <Tabs.Trigger value="menu">{t('menu', 'Menu')}</Tabs.Trigger>
          <Tabs.Trigger value="tables">{t('tables', 'Tables')}</Tabs.Trigger>
          <Tabs.Trigger value="token">{t('client-token', 'Client token')}</Tabs.Trigger>
        </Tabs.List>
        <Tabs.Content value="settings" keepMounted>
          <PosForm key={pos.updatedAt.toString()} pos={pos} />
        </Tabs.Content>
        <Tabs.Content value="menu" keepMounted>
          <ProductGroupsEditor pos={pos} />
        </Tabs.Content>
        <Tabs.Content value="tables" keepMounted>
          <SlotsEditor pos={pos} />
        </Tabs.Content>
        <Tabs.Content value="token">
          <ClientToken posId={pos.id} />
        </Tabs.Content>
      </Tabs>
    </div>
  );
};

/** One POS: its settings and payments, menu, tables and client token. */
export const PosPage = () => {
  const { t } = useTranslation('sales');
  const { posId = '' } = useParams();
  const pos = useQuery(orpc.pos.get.queryOptions({ input: { id: posId } }));

  return (
    <PageContainer>
      <SettingsHeader
        parent={{
          label: t('point-of-sale', 'Point of sale'),
          to: paths.settingsPosList,
          icon: IconBuildingStore,
        }}
        title={pos.data?.name ?? t('pos', 'POS')}
      />
      <div className="styled-scroll min-h-0 flex-1 overflow-y-auto">
        {pos.isPending && <Loading />}
        {pos.error && <ErrorState error={pos.error} retry={() => void pos.refetch()} />}
        {pos.data && <Sections pos={pos.data} />}
      </div>
    </PageContainer>
  );
};
