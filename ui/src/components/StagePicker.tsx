import { useQuery } from '@tanstack/react-query';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useMe } from '~/lib/me.ts';
import { orpc } from '~/orpc.ts';
import { Picker } from './Picker.tsx';
import { FieldGrid, PlainField, SettingField } from './SettingsFields.tsx';
import { StageSelect } from './StageSelect.tsx';

/** The two fields of a form that picks a stage: the pipeline only narrows the stages. */
export type StageChoice = { pipelineId: string | null; stageId: string };

/**
 * Every pipeline the member sees as `Board / Pipeline`, and the stages of the one picked; none
 * are asked for when `enabled` is false.
 */
const usePipelineStages = (pipelineId: string | null | undefined, enabled = true) => {
  const boards = useQuery({ ...orpc.boards.list.queryOptions({ input: {} }), enabled });

  const stages = useQuery({
    ...orpc.stages.list.queryOptions({ input: { pipelineId: pipelineId ?? '' } }),
    enabled: enabled && Boolean(pipelineId),
  });

  const pipelines = (boards.data ?? []).flatMap((board) =>
    board.pipelines.map((pipeline) => ({
      value: pipeline.id,
      label: `${board.name} / ${pipeline.name}`,
    })),
  );

  return { pipelines, loading: boards.isPending, stages: stages.data ?? [] };
};

/**
 * A board's pipeline, then one of that pipeline's stages, as two fields of the
 * surrounding settings form; a new pipeline clears the stage.
 */
export const StagePicker = () => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<StageChoice>();
  const pipelineId = useWatch({ control, name: 'pipelineId' });
  const { pipelines, loading, stages } = usePipelineStages(pipelineId);

  return (
    <FieldGrid>
      <SettingField control={control} name="pipelineId" label={t('pipeline', 'Pipeline')}>
        {(field) => (
          <Picker
            variant="outline"
            className="w-full"
            label={t('pipeline', 'Pipeline')}
            placeholder={t('pick-pipeline', 'Pick a pipeline')}
            loading={loading}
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
            stages={stages}
            value={field.value}
            onChange={field.onChange}
            disabled={!pipelineId}
          />
        )}
      </SettingField>
    </FieldGrid>
  );
};

/** A stage that may be left unset: none, or a pipeline and one of its stages. */
export type OptionalStage = { pipelineId?: string | null; stageId?: string | null };

/**
 * The same two choices for a setting that keeps them in one value; clearing the pipeline
 * clears the stage, and so the setting. Pipelines are listed to members who see deals; others
 * only read whether a stage is set.
 */
export const OptionalStageFields = ({
  value,
  onChange,
  none,
}: {
  value: OptionalStage;
  onChange: (choice: { pipelineId: string | null; stageId: string | null }) => void;
  none: string;
}) => {
  const { t } = useTranslation('sales');
  const seesDeals = useMe().sees('deal.view');
  const { pipelines, loading, stages } = usePipelineStages(value.pipelineId, seesDeals);

  if (!seesDeals) {
    return (
      <PlainField label={t('stage', 'Stage')}>
        <p className="text-sm text-muted-foreground">
          {value.stageId ? t('stage-not-shown', 'A stage of a pipeline you don’t see') : none}
        </p>
      </PlainField>
    );
  }

  return (
    <FieldGrid>
      <PlainField label={t('pipeline', 'Pipeline')}>
        <Picker
          variant="outline"
          className="w-full"
          label={t('pipeline', 'Pipeline')}
          none={none}
          loading={loading}
          value={value.pipelineId}
          onChange={(pipelineId) => onChange({ pipelineId, stageId: null })}
          options={pipelines}
        />
      </PlainField>
      <PlainField label={t('stage', 'Stage')}>
        <StageSelect
          stages={stages}
          value={value.stageId ?? ''}
          onChange={(stageId) => onChange({ pipelineId: value.pipelineId ?? null, stageId })}
          disabled={!value.pipelineId}
        />
      </PlainField>
    </FieldGrid>
  );
};
