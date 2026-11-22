import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { FieldGrid, PlainField, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import { orpc } from '~/orpc.ts';
import type { PlanDraft } from './draft.ts';
import { ChoiceTiles } from './fields.tsx';
import { PRIORITIES, usePricingLabels } from './labels.ts';

/** How the plan prices: at checkout, as the public price, or as a POS's or a deal's base price. */
const PriorityField = () => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();
  const { control, setValue } = useFormContext<PlanDraft>();
  const scheduled = useWatch({ control, name: 'activeWindows' }).length > 0;
  const dirty = { shouldDirty: true };

  // A POS has no board, pipeline or stage, and a deal's line takes its base price at any stage.
  const priced = (next: PlanDraft['priority']) => {
    if (next === 'posBase') {
      setValue('boardId', null, dirty);
      setValue('pipelineId', null, dirty);
    }

    if (next === 'posBase' || next === 'pipelineBase') setValue('stageId', null, dirty);
  };

  return (
    <SettingField
      control={control}
      name="priority"
      label={t('prices-as', 'Prices')}
      description={
        scheduled
          ? t('scheduled-at-checkout', 'A plan with set times prices at checkout.')
          : undefined
      }
    >
      {(field) => (
        <ChoiceTiles
          value={field.value}
          onChange={(next) => {
            field.onChange(next);
            priced(next);
          }}
          values={PRIORITIES}
          labels={labels.priority}
          hints={labels.priorityHint}
          locked={(each) => scheduled && each !== 'none'}
        />
      )}
    </SettingField>
  );
};

/** The deals the plan holds in, as one choice: any, a board's, or a pipeline's; then a stage. */
const DealPlace = () => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<PlanDraft>();

  const [boardId, pipelineId, stageId, priority] = useWatch({
    control,
    name: ['boardId', 'pipelineId', 'stageId', 'priority'],
  });

  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  const stages = useQuery({
    ...orpc.stages.list.queryOptions({ input: { pipelineId: pipelineId ?? '' } }),
    enabled: Boolean(pipelineId) && priority !== 'pipelineBase',
  });

  const options = (boards.data ?? []).flatMap((board) => [
    {
      value: `board:${board.id}`,
      label: t('board-every-pipeline', '{{board}}: every pipeline', { board: board.name }),
    },
    ...board.pipelines.map((pipeline) => ({
      value: `pipeline:${pipeline.id}`,
      label: `${board.name} › ${pipeline.name}`,
    })),
  ]);

  const dirty = { shouldDirty: true };
  const picked = pipelineId ? `pipeline:${pipelineId}` : boardId ? `board:${boardId}` : null;

  const pick = (value: string | null) => {
    const [kind = '', id = null] = value?.split(':') ?? [];

    const board = boards.data?.find(
      (each) => each.id === id || each.pipelines.some((pipeline) => pipeline.id === id),
    );

    setValue('boardId', kind ? (board?.id ?? null) : null, dirty);
    setValue('pipelineId', kind === 'pipeline' ? id : null, dirty);
    setValue('stageId', null, dirty);
  };

  return (
    <FieldGrid>
      <PlainField label={t('deals-in', 'Deals in')}>
        <Picker
          variant="outline"
          label={t('deals-in', 'Deals in')}
          none={t('any-deal', 'Any deal')}
          loading={boards.isPending}
          options={options}
          value={picked}
          onChange={pick}
        />
      </PlainField>
      {priority !== 'pipelineBase' && (
        <PlainField label={t('stage', 'Stage')}>
          <Picker
            variant="outline"
            label={t('stage', 'Stage')}
            none={t('any-stage', 'Any stage')}
            disabled={!pipelineId}
            loading={stages.isFetching}
            options={(stages.data ?? []).map((each) => ({ value: each.id, label: each.name }))}
            value={stageId}
            onChange={(id) => setValue('stageId', id, dirty)}
          />
        </PlainField>
      )}
    </FieldGrid>
  );
};

/** The POS and deals the plan reaches as its places are edited: where it will price. */
const Reach = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();

  const [priority, branchIds, departmentIds, boardId, pipelineId, stageId] = useWatch({
    control,
    name: ['priority', 'branchIds', 'departmentIds', 'boardId', 'pipelineId', 'stageId'],
  });

  const reach = useQuery({
    ...orpc.pricing.reach.queryOptions({
      input: {
        priority: priority === 'none' ? null : priority,
        branchIds,
        departmentIds,
        boardId,
        pipelineId,
        stageId,
      },
    }),
    placeholderData: keepPreviousData,
  });

  const pos = reach.data?.pos;
  const dealScoped = Boolean(boardId || pipelineId || stageId);

  const posLine =
    priority === 'pipelineBase'
      ? t('reach-pos-deal-base', 'A deal base price prices deals only.')
      : dealScoped
        ? t('reach-pos-deals', 'A plan for some deals prices no POS.')
        : pos && pos.length > 0
          ? pos.map((each) => each.name).join(', ')
          : pos
            ? t('reach-pos-none', 'No POS is in these branches and departments.')
            : null;

  const dealLine =
    priority === 'posBase'
      ? t('reach-deals-pos-base', 'A POS menu price prices at a POS only.')
      : dealScoped
        ? t('reach-deals-some', 'Deals in the board or pipeline picked above.')
        : t('reach-deals-any', 'Deals in any pipeline, in these branches and departments.');

  return (
    <div className="flex flex-col gap-1 rounded-md bg-muted/50 px-3 py-2 text-sm">
      {posLine && (
        <p>
          <span className="font-medium">{t('reach-pos', 'POS')}: </span>
          <span className="text-muted-foreground">{posLine}</span>
        </p>
      )}
      <p>
        <span className="font-medium">{t('reach-deals', 'Deals')}: </span>
        <span className="text-muted-foreground">{dealLine}</span>
      </p>
    </div>
  );
};

/**
 * Where the plan prices and how: at checkout or as a base price, in which branches and
 * departments, and for deals their board, pipeline and stage, with the POS that puts it in.
 */
export const WhereSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlanDraft>();
  const priority = useWatch({ control, name: 'priority' });

  return (
    <SettingsSection
      title={t('pricing-where', 'Where')}
      description={t(
        'pricing-where-hint',
        'How and where the plan prices. Left empty, it holds everywhere.',
      )}
    >
      <PriorityField />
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
      {priority !== 'posBase' && <DealPlace />}
      <Reach />
    </SettingsSection>
  );
};
