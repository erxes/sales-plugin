import { useMutation, useQuery } from '@tanstack/react-query';
import { Input, PanelFormLayout, PanelFormRow, type TRecordDraftProps } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Picker } from '~/components/Picker.tsx';
import { CompanyPicker, CustomerPicker, DateField, MembersPicker } from '~/components/pickers.tsx';
import { StageSelect } from '~/components/StageSelect.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';

/** What an opener may start a deal with: the board's column, or a contact's panel. */
const Defaults = z
  .object({
    pipelineId: z.string(),
    stageId: z.string(),
    customerId: z.string().nullable(),
    companyId: z.string().nullable(),
  })
  .partial();

type Draft = {
  name: string;
  stageId: string | null;
  customerId: string | null;
  companyId: string | null;
  assignedUserIds: string[];
  closeDate: Date | null;
};

/** A pipeline, then one of its open stages: the first ones until the member picks. */
const usePlacement = (defaults: z.infer<typeof Defaults>) => {
  const [picked, setPipelineId] = useState(defaults.pipelineId ?? null);
  const boards = useQuery(orpc.boards.list.queryOptions({ input: {} }));

  const pipelines = (boards.data ?? []).flatMap((board) =>
    board.pipelines.map((pipeline) => ({
      value: pipeline.id,
      label: `${board.name} / ${pipeline.name}`,
    })),
  );

  const pipelineId = picked ?? pipelines[0]?.value ?? null;

  const stages = useQuery({
    ...orpc.stages.list.queryOptions({ input: { pipelineId: pipelineId ?? '' } }),
    enabled: Boolean(pipelineId),
  });

  return {
    pipelineId,
    setPipelineId,
    pipelines,
    loading: boards.isPending,
    stages: stages.data ?? [],
    firstStage: stages.data?.find((stage) => !stage.archivedAt)?.id ?? null,
  };
};

const picker = { variant: 'outline' as const, className: 'w-full' };

/** Who the deal is for, who works on it, and when it should close. */
const PeopleRows = ({ draft, set }: { draft: Draft; set: (change: Partial<Draft>) => void }) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <PanelFormRow label={t('customer', 'Customer')} icon={FIELD_ICONS.customer}>
        <CustomerPicker
          {...picker}
          value={draft.customerId}
          onChange={(customerId) => set({ customerId })}
        />
      </PanelFormRow>
      <PanelFormRow label={t('company', 'Company')} icon={FIELD_ICONS.company}>
        <CompanyPicker
          {...picker}
          value={draft.companyId}
          onChange={(companyId) => set({ companyId })}
        />
      </PanelFormRow>
      <PanelFormRow label={t('assignees', 'Assignees')} icon={FIELD_ICONS.assignees}>
        <MembersPicker
          {...picker}
          value={draft.assignedUserIds}
          onChange={(assignedUserIds) => set({ assignedUserIds })}
        />
      </PanelFormRow>
      <PanelFormRow label={t('close-date', 'Close date')} icon={FIELD_ICONS.closeDate}>
        <DateField
          {...picker}
          label={t('close-date', 'Close date')}
          value={draft.closeDate}
          onChange={(closeDate) => set({ closeDate })}
          placeholder={t('none', 'None')}
        />
      </PanelFormRow>
    </>
  );
};

/**
 * A new deal in core's side panel, under its "New deal" header: from a stage's add (that stage),
 * from a customer's or company's Deals tab (that contact), or the page's Add deal.
 */
export const DealNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('sales');
  const start = Defaults.safeParse(defaults).data ?? {};
  const placement = usePlacement(start);

  const [draft, setDraft] = useState<Draft>({
    name: '',
    stageId: start.stageId ?? null,
    customerId: start.customerId ?? null,
    companyId: start.companyId ?? null,
    assignedUserIds: [],
    closeDate: null,
  });

  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));
  const stageId = draft.stageId ?? placement.firstStage;

  const create = useMutation(
    orpc.deals.create.mutationOptions(useMutationHandlers([orpc.deals.key(), orpc.stages.key()])),
  );

  return (
    <form
      className="flex min-h-0 flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();

        if (!stageId || !draft.name.trim()) return;

        create.mutate({ ...draft, stageId }, { onSuccess: (deal) => onCreated(deal.id) });
      }}
    >
      <PanelFormLayout
        onCancel={onCancel}
        saving={create.isPending}
        saveLabel={t('create', 'Create')}
      >
        <PanelFormRow label={t('name', 'Name')} icon={FIELD_ICONS.name} required>
          <Input
            id="deal-name"
            required
            maxLength={500}
            aria-label={t('name', 'Name')}
            placeholder={t('name', 'Name')}
            value={draft.name}
            variant="bordered"
            onChange={(event) => set({ name: event.target.value })}
          />
        </PanelFormRow>
        <PanelFormRow label={t('pipeline', 'Pipeline')} icon={FIELD_ICONS.pipeline}>
          <Picker
            {...picker}
            label={t('pipeline', 'Pipeline')}
            placeholder={t('pick-pipeline', 'Pick a pipeline')}
            loading={placement.loading}
            value={placement.pipelineId}
            onChange={(pipelineId) => {
              placement.setPipelineId(pipelineId);
              set({ stageId: null });
            }}
            options={placement.pipelines}
          />
        </PanelFormRow>
        <PanelFormRow label={t('stage', 'Stage')} icon={FIELD_ICONS.stage}>
          <StageSelect
            stages={placement.stages}
            value={stageId ?? ''}
            disabled={!placement.pipelineId}
            onChange={(next) => set({ stageId: next })}
          />
        </PanelFormRow>
        <PeopleRows draft={draft} set={set} />
      </PanelFormLayout>
    </form>
  );
};
