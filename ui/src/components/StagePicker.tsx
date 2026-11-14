import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import { Field } from '../../components/Field.tsx';
import { Picker } from '../../components/Picker.tsx';
import { StageSelect } from '../../components/StageSelect.tsx';
import { orpc } from '../../orpc.ts';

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
    <div className="grid gap-4 sm:grid-cols-2">
      <Field label={t('pipeline', 'Pipeline')}>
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
      </Field>
      <Field label={t('stage', 'Stage')}>
        <StageSelect
          stages={stages.data ?? []}
          value={stageId}
          onChange={onStage}
          disabled={!pipelineId}
        />
      </Field>
    </div>
  );
};
