import { useMutation, useQuery } from '@tanstack/react-query';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMe } from '../../lib/me.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { StageConfig } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { StageConfigDialog } from './StageConfigDialog.tsx';
import { SettingsList, SettingsRow } from '../../components/SettingsList.tsx';

/** The stages that issue or return receipts when a deal enters them. */
export const StageConfigs = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('ebarimt.manage');
  const configs = useQuery(orpc.ebarimt.stageConfigs.queryOptions());
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));
  const [editing, setEditing] = useState<{ config?: StageConfig } | null>(null);

  const remove = useMutation(
    orpc.ebarimt.removeStageConfig.mutationOptions(useMutationHandlers([orpc.ebarimt.key()])),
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
          'stage-configs-hint',
          'A deal entering one of these stages gets a receipt, or has its receipts returned.',
        )}
        addLabel={t('add-stage-config', 'Add stage')}
        onAdd={() => setEditing({})}
        loading={configs.isPending}
        error={configs.error}
        retry={() => void configs.refetch()}
        empty={
          configs.data?.length === 0 ? t('no-stage-configs', 'No stages issue receipts yet.') : null
        }
      >
        {configs.data?.map((config) => (
          <SettingsRow
            canChange={canChange}
            key={config.id}
            title={config.title}
            detail={`${pipelineName.get(config.pipelineId) ?? ''} / ${config.stageName} · ${
              config.kind === 'put'
                ? t('kind-put', 'Issue a receipt')
                : t('kind-return', 'Return the receipts')
            }`}
            onEdit={() => setEditing({ config })}
            onRemove={() => remove.mutate({ id: config.id })}
          />
        ))}
      </SettingsList>
      {editing && <StageConfigDialog config={editing.config} onClose={() => setEditing(null)} />}
    </>
  );
};
