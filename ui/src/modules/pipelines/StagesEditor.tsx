import { IconAdjustmentsHorizontal, IconTrash } from '@tabler/icons-react';
import { Button, ColorPicker, Form, IconTip, Select } from 'erxes-ui';
import { useState } from 'react';
import { useFieldArray, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { AddRow, SortableList, SortableRow } from '~/components/SortableList.tsx';
import { STAGE_COLORS } from '~/components/StageDot.tsx';
import { PROBABILITIES, type Probability } from '~/lib/types.ts';
import type { PipelineDraft } from './pipelineDraft.ts';
import { StageRules, StageSummary, useHasRules } from './StageMoveRules.tsx';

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

/** One stage: its colour, name and probability; its rules fold open under it. */
const StageRow = ({ id, index, onRemove }: { id: string; index: number; onRemove: () => void }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PipelineDraft>();
  const name = useWatch({ control, name: `stages.${index}.name` }) || String(index + 1);
  const hasRules = useHasRules(index);
  const [open, setOpen] = useState(false);
  const rulesLabel = t('stage-rules-of', 'Who sees {{name}} and moves its deals', { name });

  return (
    <SortableRow
      id={id}
      label={t('move-named', 'Move {{name}}', { name })}
      below={open ? <StageRules index={index} /> : <StageSummary index={index} />}
    >
      <ColorField index={index} />
      <TextSetting
        control={control}
        name={`stages.${index}.name`}
        hideLabel
        label={t('stage-name', 'Stage name')}
        className="flex-1"
      />
      <ProbabilityField index={index} />
      <IconTip label={rulesLabel}>
        <Button
          type="button"
          variant={hasRules ? 'secondary' : 'ghost'}
          size="icon"
          aria-label={rulesLabel}
          aria-expanded={open}
          onClick={() => setOpen((shown) => !shown)}
        >
          <IconAdjustmentsHorizontal />
        </Button>
      </IconTip>
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove-stage', 'Remove {{name}}', { name })}
        onClick={onRemove}
      >
        <IconTrash />
      </Button>
    </SortableRow>
  );
};

/**
 * The pipeline's stages in order, as core's lead stages: drag to reorder, rename, set the win
 * probability and colour, open a stage's rules, add one at the end and remove one.
 */
export const StagesEditor = () => {
  const { t } = useTranslation('sales');
  const { control, getValues } = useFormContext<PipelineDraft>();
  const stages = useFieldArray({ control, name: 'stages' });
  const ids = stages.fields.map((stage) => stage.id);

  return (
    <SettingsSection
      title={t('stages', 'Stages')}
      description={t(
        'stages-hint-drag',
        'The steps a deal moves through, in order, and how likely each wins. Drag to reorder.',
      )}
    >
      <SortableList
        ids={ids}
        nameOf={(id) => getValues(`stages.${ids.indexOf(String(id))}.name`) || String(id)}
        onMove={(from, to) => stages.move(from, to)}
        footer={
          <AddRow
            placeholder={t('new-stage', 'New stage')}
            action={t('add-stage', 'Add stage')}
            onAdd={(name) =>
              stages.append({
                name,
                probability: '10',
                color: NEXT_COLORS[stages.fields.length % NEXT_COLORS.length],
              })
            }
          />
        }
      >
        {stages.fields.map((stage, index) => (
          <StageRow
            key={stage.id}
            id={stage.id}
            index={index}
            onRemove={() => stages.remove(index)}
          />
        ))}
      </SortableList>
    </SettingsSection>
  );
};
