import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Dialog, Input, Select, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Field } from '../../components/Field.tsx';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { Overrides, StageConfig, StageConfigInput } from '../../lib/types.ts';
import { client, orpc } from '../../orpc.ts';
import { PaymentCodes } from './PaymentCodes.tsx';
import { ReceiptFields } from './ReceiptFields.tsx';
import { StagePicker } from '../../components/StagePicker.tsx';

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
      <section className="flex flex-col gap-3" aria-labelledby="stage-config-overrides">
        <h3 id="stage-config-overrides" className="text-sm font-semibold">
          {t('stage-overrides', 'Different from the settings')}
        </h3>
        <ReceiptFields
          idPrefix="stage-config"
          value={overrides}
          inherited={settings.data ?? {}}
          onChange={onChange}
        />
      </section>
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
    <div className="grid gap-4 sm:grid-cols-2">
      <Field id="stage-config-title" label={t('title', 'Title')}>
        <Input
          id="stage-config-title"
          required
          maxLength={200}
          value={draft.title}
          onChange={(event) => set({ title: event.target.value })}
        />
      </Field>
      <Field id="stage-config-kind" label={t('on-entering', 'On entering the stage')}>
        <KindSelect value={draft.kind} onChange={(kind) => set({ kind })} />
      </Field>
    </div>
  );
};

/** Adds or changes what entering a stage does: issue a receipt, or return them. */
export const StageConfigDialog = ({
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

  const title = config ? t('edit-stage-config', 'Edit stage') : t('new-stage-config', 'New stage');

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content className="max-h-screen max-w-2xl overflow-y-auto">
        <Dialog.Header>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
        </Dialog.Header>
        <form
          className="flex flex-col gap-5"
          onSubmit={(event) => {
            event.preventDefault();

            if (draft.stageId && draft.title.trim()) save.mutate(draft);
          }}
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
          <Dialog.Footer>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button
              type="submit"
              disabled={save.isPending || !draft.stageId || !draft.title.trim()}
            >
              {save.isPending && <Spinner size="sm" />}
              {t('save', 'Save')}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
};
