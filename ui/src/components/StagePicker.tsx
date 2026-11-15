import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { FormRow } from './FormSheet.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { Picker } from './Picker.tsx';
import { StageSelect } from './StageSelect.tsx';
import { orpc } from '~/orpc.ts';

/** A board, then one of its pipelines, then one of that pipeline's stages. */
export const StagePicker = ({
  pipelineId,
  stageId,
  onPipeline,
  onStage,
}: {
  pipelineId: string | null;
  stageId: string;
  onPipeline: (pipelineId: string | null) => void;
  onStage: (stageId: string) => void;
}) => {
  const { t } = useTranslation('sales');
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  const stages = useQuery({
    ...orpc.stages.list.queryOptions({ input: { pipelineId: pipelineId ?? '' } }),
    enabled: Boolean(pipelineId),
  });

  const pipelines = (boards.data ?? []).flatMap((board) =>
    board.pipelines.map((pipeline) => ({
      value: pipeline.id,
      label: `${board.name} / ${pipeline.name}`,
    })),
  );

  return (
    <div className="flex flex-col gap-1">
      <FormRow label={t('pipeline', 'Pipeline')} icon={FIELD_ICONS.pipeline}>
        <Picker
          variant="outline"
          className="w-full"
          label={t('pipeline', 'Pipeline')}
          placeholder={t('pick-pipeline', 'Pick a pipeline')}
          loading={boards.isPending}
          value={pipelineId}
          onChange={onPipeline}
          options={pipelines}
        />
      </FormRow>
      <FormRow label={t('stage', 'Stage')} icon={FIELD_ICONS.stage}>
        <StageSelect
          stages={stages.data ?? []}
          value={stageId}
          onChange={onStage}
          disabled={!pipelineId}
        />
      </FormRow>
    </div>
  );
};
