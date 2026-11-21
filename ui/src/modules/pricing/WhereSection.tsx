import { useQuery } from '@tanstack/react-query';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { FieldGrid, PlainField, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import { orpc } from '~/orpc.ts';
import type { PlanDraft } from './draft.ts';

/** The board, pipeline and stage a deal must be in; each narrows the one before. */
const DealPlace = () => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<PlanDraft>();
  const [boardId, pipelineId] = useWatch({ control, name: ['boardId', 'pipelineId'] });
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  const stages = useQuery({
    ...orpc.stages.list.queryOptions({ input: { pipelineId: pipelineId ?? '' } }),
    enabled: Boolean(pipelineId),
  });

  const board = boards.data?.find((each) => each.id === boardId);
  const any = t('any', 'Any');
  const dirty = { shouldDirty: true };

  return (
    <FieldGrid columns={3}>
      <PlainField label={t('board', 'Board')}>
        <Picker
          variant="outline"
          label={t('board', 'Board')}
          none={any}
          loading={boards.isPending}
          options={(boards.data ?? []).map((each) => ({ value: each.id, label: each.name }))}
          value={boardId}
          onChange={(id) => {
            setValue('boardId', id, dirty);
            setValue('pipelineId', null, dirty);
            setValue('stageId', null, dirty);
          }}
        />
      </PlainField>
      <SettingField control={control} name="pipelineId">
        {(field) => (
          <PlainField label={t('pipeline', 'Pipeline')}>
            <Picker
              variant="outline"
              label={t('pipeline', 'Pipeline')}
              none={any}
              disabled={!board}
              options={(board?.pipelines ?? []).map((each) => ({
                value: each.id,
                label: each.name,
              }))}
              value={field.value}
              onChange={(id) => {
                field.onChange(id);
                setValue('stageId', null, dirty);
              }}
            />
          </PlainField>
        )}
      </SettingField>
      <SettingField control={control} name="stageId">
        {(field) => (
          <PlainField label={t('stage', 'Stage')}>
            <Picker
              variant="outline"
              label={t('stage', 'Stage')}
              none={any}
              disabled={!pipelineId}
              loading={stages.isFetching}
              options={(stages.data ?? []).map((each) => ({ value: each.id, label: each.name }))}
              value={field.value}
              onChange={field.onChange}
            />
          </PlainField>
        )}
      </SettingField>
    </FieldGrid>
  );
};

/** Where the plan holds: branches and departments, and for deals their board, pipeline and stage. */
export const WhereSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();

  return (
    <SettingsSection
      title={t('pricing-where', 'Where')}
      description={t('pricing-where-hint', 'Empty holds everywhere.')}
    >
      <FieldGrid>
        {(['branchIds', 'departmentIds'] as const).map((name) => (
          <SettingField key={name} control={control} name={name}>
            {(field) => (
              <PlainField
                label={
                  name === 'branchIds' ? t('branches', 'Branches') : t('departments', 'Departments')
                }
              >
                <TeamsPicker
                  kind={name === 'branchIds' ? 'branch' : 'department'}
                  variant="outline"
                  className="w-full"
                  empty={t('anywhere', 'Anywhere')}
                  value={field.value}
                  onChange={field.onChange}
                />
              </PlainField>
            )}
          </SettingField>
        ))}
      </FieldGrid>
      <DealPlace />
    </SettingsSection>
  );
};
