import { IconBuildingStore, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';
import { ErkhetHeader } from './ErkhetHeader.tsx';

/** `/sales/settings/erkhet/pos`: the POS whose paid and returned orders go to Erkhet. */
export const ErkhetPosListPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('erkhet.manage');
  const configs = useQuery(orpc.erkhet.posConfigs.queryOptions());
  const all = configs.data ?? [];
  const navigate = useNavigate();
  const open = (id: string) => void navigate(paths.settingsErkhetPos(id));

  const remove = useMutation(
    orpc.erkhet.removePosConfig.mutationOptions(useMutationHandlers([orpc.erkhet.key()])),
  );

  const add = canChange ? () => open('new') : undefined;

  const rows = all.map((config) => ({
    id: config.id,
    title: config.posName,
    detail: config.enabled
      ? [config.account, config.location].filter(Boolean).join(' / ')
      : t('off', 'Off'),
  }));

  return (
    <PageContainer>
      <ErkhetHeader
        title={t('pos-list', 'POS')}
        addLabel={t('add-erkhet-pos', 'Add POS')}
        onAdd={add}
      />
      <SettingsTable
        tableId="sales_erkhet_pos"
        rows={rows}
        count={t('pos-count', '{{count}} POS', { count: rows.length })}
        canChange={canChange}
        nameLabel={t('pos', 'POS')}
        detailLabel={t('erkhet-stock-from', 'Sells from')}
        onOpen={open}
        onRemove={(id) => remove.mutate({ id })}
        loading={configs.isPending}
        error={configs.error}
        retry={() => void configs.refetch()}
        empty={
          <EmptyState
            icon={<IconBuildingStore />}
            title={t('no-erkhet-pos', 'No POS sends to Erkhet yet')}
            description={t(
              'erkhet-pos-hint',
              'These POS send each paid order to Erkhet, and its return once returned.',
            )}
            action={
              add && (
                <Button onClick={add}>
                  <IconPlus />
                  {t('add-erkhet-pos', 'Add POS')}
                </Button>
              )
            }
          />
        }
      />
    </PageContainer>
  );
};
