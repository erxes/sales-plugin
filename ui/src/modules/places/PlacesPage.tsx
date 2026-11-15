import { IconPackages, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { SettingsHeader, SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { usePanel } from '~/lib/panel.ts';
import type { StagePlaces } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { PlacesSheet } from './PlacesSheet.tsx';

/** What the stage does, in a few words. */
const useDetail = () => {
  const { t } = useTranslation('sales');

  return (config: StagePlaces) =>
    [
      config.split && t('splits-packages', 'Splits packages'),
      config.places.length > 0 &&
        t('place-rules-count', '{{count}} place rules', { count: config.places.length }),
      config.print &&
        t('slip-groups-count', 'Prints {{count}} slips', {
          count: Math.max(1, config.print.groups.length),
        }),
    ]
      .filter(Boolean)
      .join(' · ');
};

/** `/sales/settings/places`: the stages that split and place a deal's lines. */
export const PlacesPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('pipeline.manage');
  const configs = useQuery(orpc.places.list.queryOptions());
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));
  const panel = usePanel('place');
  const detailOf = useDetail();

  const remove = useMutation(
    orpc.places.remove.mutationOptions(useMutationHandlers([orpc.places.key()])),
  );

  const pipelineName = new Map(
    (boards.data ?? []).flatMap((board) =>
      board.pipelines.map((pipeline) => [pipeline.id, `${board.name} / ${pipeline.name}`]),
    ),
  );

  const all = configs.data ?? [];
  const editing = all.find((config) => config.id === panel.openId);
  const add = canChange ? () => panel.open('new') : undefined;

  const rows = all.map((config) => ({
    id: config.id,
    title: `${pipelineName.get(config.pipelineId) ?? ''} / ${config.stageName}`,
    detail: detailOf(config),
  }));

  return (
    <PageContainer>
      <SettingsHeader
        title={t('product-places', 'Product places')}
        icon={IconPackages}
        addLabel={t('add-stage-config', 'Add stage')}
        onAdd={add}
      />
      <SettingsTable
        tableId="sales_places"
        rows={rows}
        count={t('stage-count', '{{count}} stages', { count: rows.length })}
        canChange={canChange}
        nameLabel={t('stage', 'Stage')}
        detailLabel={t('details', 'Details')}
        onOpen={panel.open}
        onRemove={(id) => remove.mutate({ id })}
        loading={configs.isPending}
        error={configs.error}
        retry={() => void configs.refetch()}
        empty={
          <EmptyState
            icon={<IconPackages />}
            title={t('no-product-places', 'No stages place products yet')}
            description={t(
              'product-places-hint',
              'When a deal enters one of these stages, its lines split into packages and go to a branch and department.',
            )}
            action={
              add && (
                <Button onClick={add}>
                  <IconPlus />
                  {t('add-stage-config', 'Add stage')}
                </Button>
              )
            }
          />
        }
      />
      {canChange && (panel.isNew || editing) && (
        <PlacesSheet key={panel.openId} config={editing} onClose={panel.close} />
      )}
    </PageContainer>
  );
};
