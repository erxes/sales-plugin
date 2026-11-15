import { IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { usePanel } from '~/lib/panel.ts';
import { orpc } from '~/orpc.ts';
import { EbarimtHeader } from './EbarimtHeader.tsx';
import { StageConfigSheet } from './StageConfigSheet.tsx';

/** `/sales/settings/ebarimt/stages`: the stages that issue or return receipts when a deal enters them. */
export const StageConfigsPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('ebarimt.manage');
  const configs = useQuery(orpc.ebarimt.stageConfigs.queryOptions());
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));
  const all = configs.data ?? [];
  const panel = usePanel('stage');

  const remove = useMutation(
    orpc.ebarimt.removeStageConfig.mutationOptions(useMutationHandlers([orpc.ebarimt.key()])),
  );

  const pipelineName = new Map(
    (boards.data ?? []).flatMap((board) =>
      board.pipelines.map((pipeline) => [pipeline.id, `${board.name} / ${pipeline.name}`]),
    ),
  );

  const add = canChange ? () => panel.open('new') : undefined;
  const editing = all.find((config) => config.id === panel.openId);

  const rows = all.map((config) => ({
    id: config.id,
    title: config.title,
    detail: `${pipelineName.get(config.pipelineId) ?? ''} / ${config.stageName} · ${
      config.kind === 'put'
        ? t('kind-put', 'Issue a receipt')
        : t('kind-return', 'Return the receipts')
    }`,
  }));

  return (
    <PageContainer>
      <EbarimtHeader
        title={t('stage-configs', 'Stages')}
        addLabel={t('add-stage-config', 'Add stage')}
        onAdd={add}
      />
      <SettingsTable
        tableId="sales_ebarimt_stages"
        rows={rows}
        count={t('stage-count', '{{count}} stages', { count: rows.length })}
        canChange={canChange}
        nameLabel={t('title', 'Title')}
        detailLabel={t('stage', 'Stage')}
        onOpen={panel.open}
        onRemove={(id) => remove.mutate({ id })}
        loading={configs.isPending}
        error={configs.error}
        retry={() => void configs.refetch()}
        empty={
          <EmptyState
            icon={<FIELD_ICONS.stage />}
            title={t('no-stage-configs', 'No stages issue receipts yet')}
            description={t(
              'stage-configs-hint',
              'A deal entering one of these stages gets a receipt, or has its receipts returned.',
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
        <StageConfigSheet key={panel.openId} config={editing} onClose={panel.close} />
      )}
    </PageContainer>
  );
};
