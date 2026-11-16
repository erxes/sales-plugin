import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, ColorPicker, Form, Label, Select } from 'erxes-ui';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { STAGE_COLORS } from '~/components/StageDot.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import { PROBABILITIES, type Probability } from '~/lib/types.ts';
import type { PipelineDraft } from './pipelineDraft.ts';

const isProbability = (value: string | null): value is Probability =>
  PROBABILITIES.some((probability) => probability === value);

/** How likely a deal in the stage is won: a percent, or won or lost outright. */
const ProbabilityField = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PipelineDraft>();

  const labelOf = (probability: Probability) =>
    probability === 'won'
      ? t('won', 'Won')
      : probability === 'lost'
        ? t('lost', 'Lost')
        : `${probability}%`;

  return (
    <SettingField
      control={control}
      name={`stages.${index}.probability`}
      hideLabel
      label={t('probability', 'Probability')}
      className="w-28"
      controlInside
    >
      {(field) => (
        <Select
          value={field.value ?? '10'}
          onValueChange={(next) => isProbability(next) && field.onChange(next)}
        >
          <Form.Control>
            <Select.Trigger>
              <Select.Value />
            </Select.Trigger>
          </Form.Control>
          <Select.Content>
            {PROBABILITIES.map((probability) => (
              <Select.Item key={probability} value={probability}>
                {labelOf(probability)}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      )}
    </SettingField>
  );
};

/** The open stages' colours in the order new stages take them, as the API picks them. */
const NEXT_COLORS = Object.values(STAGE_COLORS).slice(0, 8);

/** The stage's colour: its board column's accent and the dot beside its name. */
const ColorField = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PipelineDraft>();

  return (
    <SettingField
      control={control}
      name={`stages.${index}.color`}
      hideLabel
      label={t('stage-color', 'Stage colour')}
      className="w-14 shrink-0"
      controlInside
    >
      {(field) => (
        <ColorPicker
          aria-label={t('stage-color', 'Stage colour')}
          colors={STAGE_COLORS}
          value={field.value ?? STAGE_COLORS.slate}
          onValueChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

/** The departments that see the stage; with none and no members it is open to everyone. */
const DepartmentsField = ({ index }: { index: number }) => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<PipelineDraft>();

  const [name, memberIds] = useWatch({
    control,
    name: [`stages.${index}.name`, `stages.${index}.memberIds`],
  });

  return (
    <SettingField control={control} name={`stages.${index}.departmentIds`} className="w-44">
      {(field) => (
        <TeamsPicker
          kind="department"
          variant="outline"
          className="w-full"
          label={t('stage-departments', 'Departments that see {{name}}', { name })}
          empty={t('everyone', 'Everyone')}
          value={field.value ?? []}
          onChange={(departmentIds) => {
            field.onChange(departmentIds);
            setValue(
              `stages.${index}.visibility`,
              departmentIds.length || memberIds?.length ? 'private' : 'public',
              { shouldDirty: true },
            );
          }}
        />
      )}
    </SettingField>
  );
};

const StageRow = ({
  index,
  first,
  last,
  onMove,
  onRemove,
}: {
  index: number;
  first: boolean;
  last: boolean;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PipelineDraft>();
  const name = useWatch({ control, name: `stages.${index}.name` });

  return (
    <div className="flex items-start gap-2">
      <ColorField index={index} />
      <TextSetting
        control={control}
        name={`stages.${index}.name`}
        hideLabel
        label={t('stage-name', 'Stage name')}
        className="flex-1"
      />
      <ProbabilityField index={index} />
      <DepartmentsField index={index} />
      <div className="flex w-24 shrink-0 gap-1">
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={first}
          aria-label={t('move-up', 'Move {{name}} up', { name })}
          onClick={() => onMove(-1)}
        >
          <IconArrowUp className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          disabled={last}
          aria-label={t('move-down', 'Move {{name}} down', { name })}
          onClick={() => onMove(1)}
        >
          <IconArrowDown className="size-4" />
        </Button>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('remove-stage', 'Remove {{name}}', { name })}
          onClick={onRemove}
        >
          <IconTrash className="size-4" />
        </Button>
      </div>
    </div>
  );
};

/** What each column of the stage rows holds, since the rows' boxes carry no labels. */
const StageColumns = () => {
  const { t } = useTranslation('sales');

  return (
    <div aria-hidden="true" className="flex gap-2">
      <span className="w-14 shrink-0" />
      <Label className="flex-1">{t('stage-name', 'Stage name')}</Label>
      <Label className="w-28">{t('probability', 'Probability')}</Label>
      <Label className="w-44">{t('seen-by', 'Seen by')}</Label>
      <span className="w-24 shrink-0" />
    </div>
  );
};

/** The pipeline's stages in order: rename, set the win probability, reorder, add and remove. */
export const StagesEditor = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PipelineDraft>();
  const stages = useFieldArray({ control, name: 'stages' });

  return (
    <SettingsSection
      title={t('stages', 'Stages')}
      description={t(
        'stages-hint',
        'The steps a deal moves through, in order, and how likely each wins.',
      )}
      action={
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() =>
            stages.append({
              name: '',
              probability: '10',
              color: NEXT_COLORS[stages.fields.length % NEXT_COLORS.length],
            })
          }
        >
          <IconPlus className="size-4" />
          {t('add-stage', 'Add stage')}
        </Button>
      }
    >
      {stages.fields.length > 0 && <StageColumns />}
      {stages.fields.map((stage, index) => (
        <StageRow
          key={stage.id}
          index={index}
          first={index === 0}
          last={index === stages.fields.length - 1}
          onMove={(by) => stages.swap(index, index + by)}
          onRemove={() => stages.remove(index)}
        />
      ))}
    </SettingsSection>
  );
};
