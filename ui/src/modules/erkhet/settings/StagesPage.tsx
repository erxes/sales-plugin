import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';
import { useErkhetLabels } from '@/erkhet/labels.ts';
import { ErkhetHeader } from './ErkhetHeader.tsx';

/** `/sales/settings/erkhet/stages`: the stages that send a deal to Erkhet when it enters them. */
export const ErkhetStagesPage = () => {
  const { t } = useTranslation('sales');
  const labels = useErkhetLabels();
  const canChange = useMe().can('erkhet.manage');
  const configs = useQuery(orpc.erkhet.stageConfigs.queryOptions());
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));
  const all = configs.data ?? [];
  const navigate = useNavigate();
  const open = (id: string) => void navigate(paths.settingsErkhetStage(id));

  const remove = useMutation(
    orpc.erkhet.removeStageConfig.mutationOptions(useMutationHandlers([orpc.erkhet.key()])),
  );

  const pipelineName = new Map(
    (boards.data ?? []).flatMap((board) =>
      board.pipelines.map((pipeline) => [pipeline.id, `${board.name} / ${pipeline.name}`]),
    ),
  );

  const add = canChange ? () => open('new') : undefined;

  const rows = all.map((config) => ({
    id: config.id,
    title: config.title,
    detail: `${pipelineName.get(config.pipelineId) ?? ''} / ${config.stageName} · ${
      labels.stageKind[config.kind]
    }`,
  }));

  return (
    <PageContainer>
      <ErkhetHeader
        title={t('stage-configs', 'Stages')}
        addLabel={t('add-stage-config', 'Add stage')}
        onAdd={add}
      />
      <SettingsTable
        tableId="sales_erkhet_stages"
        rows={rows}
        count={t('stage-count', '{{count}} stages', {
          count: rows.length,
          defaultValue_one: '{{count}} stage',
        })}
        canChange={canChange}
        nameLabel={t('title', 'Title')}
        detailLabel={t('stage', 'Stage')}
        onOpen={open}
        onRemove={(id) => remove.mutate({ id })}
        loading={configs.isPending}
        error={configs.error}
        retry={() => void configs.refetch()}
        empty={
          <EmptyState
            icon={<FIELD_ICONS.stage />}
            title={t('no-erkhet-stages', 'No stages send to Erkhet yet')}
            description={t(
              'erkhet-stages-hint',
              'A deal entering one of these stages is sent to Erkhet as a sale, a stock move or a return.',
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
    </PageContainer>
  );
};
