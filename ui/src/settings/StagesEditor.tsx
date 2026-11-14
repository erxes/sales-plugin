import { IconArrowDown, IconArrowUp, IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, Input, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { TeamsPicker } from '../components/teamPickers.tsx';
import { moved, patched, without } from '../lib/list.ts';
import { PROBABILITIES, type Probability } from '../lib/types.ts';
import type { StageDraft } from './pipelineDraft.ts';

const isProbability = (value: string | null): value is Probability =>
  PROBABILITIES.some((probability) => probability === value);

/** How likely a deal in the stage is won: a percent, or won or lost outright. */
const ProbabilitySelect = ({
  value,
  onChange,
}: {
  value: Probability | undefined;
  onChange: (probability: Probability) => void;
}) => {
  const { t } = useTranslation('sales');

  const labelOf = (probability: Probability) =>
    probability === 'won'
      ? t('won', 'Won')
      : probability === 'lost'
        ? t('lost', 'Lost')
        : `${probability}%`;

  return (
    <Select value={value ?? '10'} onValueChange={(next) => isProbability(next) && onChange(next)}>
      <Select.Trigger className="h-8 w-28" aria-label={t('probability', 'Probability')}>
        <Select.Value />
      </Select.Trigger>
      <Select.Content>
        {PROBABILITIES.map((probability) => (
          <Select.Item key={probability} value={probability}>
            {labelOf(probability)}
          </Select.Item>
        ))}
      </Select.Content>
    </Select>
  );
};

/** A stage kept to departments is private; with none and no members it is open again. */
const withDepartments = (stage: StageDraft, departmentIds: string[]): Partial<StageDraft> => ({
  departmentIds,
  visibility: departmentIds.length || stage.memberIds?.length ? 'private' : 'public',
});

const StageRow = ({
  stage,
  first,
  last,
  onChange,
  onMove,
  onRemove,
}: {
  stage: StageDraft;
  first: boolean;
  last: boolean;
  onChange: (patch: Partial<StageDraft>) => void;
  onMove: (by: -1 | 1) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <span className="flex items-center gap-2">
      <Input
        aria-label={t('stage-name', 'Stage name')}
        className="h-8 flex-1"
        required
        maxLength={200}
        value={stage.name}
        onChange={(event) => onChange({ name: event.target.value })}
      />
      <ProbabilitySelect
        value={stage.probability}
        onChange={(probability) => onChange({ probability })}
      />
      <TeamsPicker
        kind="department"
        variant="outline"
        className="w-44"
        label={t('stage-departments', 'Departments that see {{name}}', { name: stage.name })}
        empty={t('everyone', 'Everyone')}
        value={stage.departmentIds ?? []}
        onChange={(departmentIds) => onChange(withDepartments(stage, departmentIds))}
      />
      <Button
        variant="ghost"
        size="icon"
        disabled={first}
        aria-label={t('move-up', 'Move {{name}} up', { name: stage.name })}
        onClick={() => onMove(-1)}
      >
        <IconArrowUp className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        disabled={last}
        aria-label={t('move-down', 'Move {{name}} down', { name: stage.name })}
        onClick={() => onMove(1)}
      >
        <IconArrowDown className="size-4" />
      </Button>
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('remove-stage', 'Remove {{name}}', { name: stage.name })}
        onClick={onRemove}
      >
        <IconTrash className="size-4" />
      </Button>
    </span>
  );
};

/** The pipeline's stages in order: rename, set the win probability, reorder, add and remove. */
export const StagesEditor = ({
  stages,
  onChange,
}: {
  stages: StageDraft[];
  onChange: (stages: StageDraft[]) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <section className="flex flex-col gap-2" aria-labelledby="stages-heading">
      <h2 id="stages-heading" className="text-sm font-semibold">
        {t('stages', 'Stages')}
      </h2>
      {stages.map((stage, index) => (
        <StageRow
          key={stage.id ?? `new-${index}`}
          stage={stage}
          first={index === 0}
          last={index === stages.length - 1}
          onChange={(patch) => onChange(patched(stages, index, patch))}
          onMove={(by) => onChange(moved(stages, index, by))}
          onRemove={() => onChange(without(stages, index))}
        />
      ))}
      <Button
        variant="outline"
        size="sm"
        className="self-start"
        onClick={() => onChange([...stages, { name: '', probability: '10' }])}
      >
        <IconPlus className="size-4" />
        {t('add-stage', 'Add stage')}
      </Button>
    </section>
  );
};
