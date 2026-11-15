import { useMutation, useQuery } from '@tanstack/react-query';
import { Input, Select } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormRow, FormSection, FormSheet } from '~/components/FormSheet.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { Overrides, StageConfig, StageConfigInput } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { PaymentCodes } from './PaymentCodes.tsx';
import { ReceiptFields } from './ReceiptFields.tsx';
import { StagePicker } from '~/components/StagePicker.tsx';

type Kind = StageConfigInput['kind'];

const KindSelect = ({ value, onChange }: { value: Kind; onChange: (kind: Kind) => void }) => {
  const { t } = useTranslation('sales');

  return (
    <Select value={value} onValueChange={(next) => onChange(next === 'return' ? 'return' : 'put')}>
      <Select.Trigger id="stage-config-kind" className="h-9">
        <Select.Value />
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="put">{t('kind-put', 'Issue a receipt')}</Select.Item>
        <Select.Item value="return">{t('kind-return', 'Return the receipts')}</Select.Item>
      </Select.Content>
    </Select>
  );
};

const Overriding = ({
  pipelineId,
  overrides,
  onChange,
}: {
  pipelineId: string | null;
  overrides: Overrides;
  onChange: (patch: Overrides) => void;
}) => {
  const { t } = useTranslation('sales');
  const settings = useQuery(orpc.ebarimt.settings.queryOptions());

  return (
    <>
      <FormSection title={t('stage-overrides', 'Different from the settings')}>
        <ReceiptFields
          idPrefix="stage-config"
          value={overrides}
          inherited={settings.data ?? {}}
          onChange={onChange}
        />
      </FormSection>
      {pipelineId && <PaymentCodes pipelineId={pipelineId} value={overrides} onChange={onChange} />}
    </>
  );
};

/** The setting's title and what entering the stage does. */
const Basics = ({
  draft,
  set,
}: {
  draft: StageConfigInput;
  set: (patch: Partial<StageConfigInput>) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <div className="flex flex-col gap-1">
      <FormRow id="stage-config-title" label={t('title', 'Title')} icon={FIELD_ICONS.name}>
        <Input
          id="stage-config-title"
          required
          maxLength={200}
          value={draft.title}
          onChange={(event) => set({ title: event.target.value })}
        />
      </FormRow>
      <FormRow
        id="stage-config-kind"
        label={t('on-entering', 'On entering the stage')}
        icon={FIELD_ICONS.stage}
      >
        <KindSelect value={draft.kind} onChange={(kind) => set({ kind })} />
      </FormRow>
    </div>
  );
};

/** Adds or changes what entering a stage does: issue a receipt, or return them (`?stage=new|<id>`). */
export const StageConfigSheet = ({
  config,
  onClose,
}: {
  config?: StageConfig;
  onClose: () => void;
}) => {
  const { t } = useTranslation('sales');
  const [pipelineId, setPipelineId] = useState(config?.pipelineId ?? null);

  const [draft, setDraft] = useState<StageConfigInput>(() => ({
    stageId: config?.stageId ?? '',
    kind: config?.kind ?? 'put',
    title: config?.title ?? '',
    overrides: config?.overrides ?? {},
  }));

  const set = (patch: Partial<StageConfigInput>) =>
    setDraft((current) => ({ ...current, ...patch }));

  const save = useMutation({
    ...useMutationHandlers([orpc.ebarimt.key()], onClose),
    // One setting per stage: moving it to another stage drops the old one.
    mutationFn: async (input: StageConfigInput) => {
      const saved = await client.ebarimt.saveStageConfig(input);

      if (config && config.stageId !== input.stageId) {
        await client.ebarimt.removeStageConfig({ id: config.id });
      }

      return saved;
    },
  });

  return (
    <FormSheet
      size="xl"
      title={config ? config.title : t('new-stage-config', 'New stage')}
      saving={save.isPending}
      canSave={Boolean(draft.stageId && draft.title.trim())}
      onSave={() => save.mutate(draft)}
      onClose={onClose}
    >
      <Basics draft={draft} set={set} />
      <StagePicker
        pipelineId={pipelineId}
        stageId={draft.stageId}
        onPipeline={(next) => {
          setPipelineId(next);
          set({ stageId: '' });
        }}
        onStage={(stageId) => set({ stageId })}
      />
      {draft.kind === 'put' && (
        <Overriding
          pipelineId={pipelineId}
          overrides={draft.overrides ?? {}}
          onChange={(patch) => set({ overrides: { ...draft.overrides, ...patch } })}
        />
      )}
    </FormSheet>
  );
};
