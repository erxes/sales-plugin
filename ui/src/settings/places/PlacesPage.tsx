import { useMutation, useQuery } from '@tanstack/react-query';
import { PageContainer, PageHeader } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsList, SettingsRow } from '../../components/SettingsList.tsx';
import { useMe } from '../../lib/me.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { StagePlaces } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { PlacesDialog } from './PlacesDialog.tsx';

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

const PlacesList = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('pipeline.manage');
  const configs = useQuery(orpc.places.list.queryOptions());
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));
  const [editing, setEditing] = useState<{ config?: StagePlaces } | null>(null);
  const detailOf = useDetail();

  const remove = useMutation(
    orpc.places.remove.mutationOptions(useMutationHandlers([orpc.places.key()])),
  );

  const pipelineName = new Map(
    (boards.data ?? []).flatMap((board) =>
      board.pipelines.map((pipeline) => [pipeline.id, `${board.name} / ${pipeline.name}`]),
    ),
  );

  return (
    <>
      <SettingsList
        canChange={canChange}
        hint={t(
          'product-places-hint',
          'When a deal enters one of these stages, its lines split into packages and go to a branch and department.',
        )}
        addLabel={t('add-stage-config', 'Add stage')}
        onAdd={() => setEditing({})}
        loading={configs.isPending}
        error={configs.error}
        retry={() => void configs.refetch()}
        empty={
          configs.data?.length === 0
            ? t('no-product-places', 'No stages place products yet.')
            : null
        }
      >
        {configs.data?.map((config) => (
          <SettingsRow
            canChange={canChange}
            key={config.id}
            title={`${pipelineName.get(config.pipelineId) ?? ''} / ${config.stageName}`}
            detail={detailOf(config)}
            onEdit={() => setEditing({ config })}
            onRemove={() => remove.mutate({ id: config.id })}
          />
        ))}
      </SettingsList>
      {editing && <PlacesDialog config={editing.config} onClose={() => setEditing(null)} />}
    </>
  );
};

/** `/sales/settings/places`: the stages that split and place a deal's lines. */
export const PlacesPage = () => {
  const { t } = useTranslation('sales');

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <h1 className="text-sm font-semibold">{t('product-places', 'Product places')}</h1>
        </PageHeader.Start>
      </PageHeader>
      <div className="styled-scroll min-h-0 flex-1 overflow-y-auto p-6">
        <PlacesList />
      </div>
    </PageContainer>
  );
};
