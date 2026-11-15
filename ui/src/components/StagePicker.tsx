import { useQuery } from '@tanstack/react-query';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { orpc } from '~/orpc.ts';
import { Picker } from './Picker.tsx';
import { FieldGrid, SettingField } from './SettingsFields.tsx';
import { StageSelect } from './StageSelect.tsx';

/** The two fields of a form that picks a stage: the pipeline only narrows the stages. */
export type StageChoice = { pipelineId: string | null; stageId: string };

/**
 * A board's pipeline, then one of that pipeline's stages, as two fields of the
 * surrounding settings form; a new pipeline clears the stage.
 */
export const StagePicker = () => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<StageChoice>();
  const pipelineId = useWatch({ control, name: 'pipelineId' });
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
    <FieldGrid>
      <SettingField control={control} name="pipelineId" label={t('pipeline', 'Pipeline')}>
        {(field) => (
          <Picker
            variant="outline"
            className="w-full"
            label={t('pipeline', 'Pipeline')}
            placeholder={t('pick-pipeline', 'Pick a pipeline')}
            loading={boards.isPending}
            value={field.value}
            onChange={(next) => {
              field.onChange(next);
              setValue('stageId', '', { shouldDirty: true });
            }}
            options={pipelines}
          />
        )}
      </SettingField>
      <SettingField control={control} name="stageId" label={t('stage', 'Stage')}>
        {(field) => (
          <StageSelect
            stages={stages.data ?? []}
            value={field.value}
            onChange={field.onChange}
            disabled={!pipelineId}
          />
        )}
      </SettingField>
    </FieldGrid>
  );
};
