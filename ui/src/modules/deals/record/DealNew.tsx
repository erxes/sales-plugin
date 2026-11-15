import { useMutation, useQuery } from '@tanstack/react-query';
import {
  DatePicker,
  Editor,
  Input,
  PanelFormLayout,
  PanelFormRow,
  type TRecordDraftProps,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Picker } from '~/components/Picker.tsx';
import { ContactField } from '~/components/Contact.tsx';
import { MembersPicker } from '~/components/pickers.tsx';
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
  description: string;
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

/** The description editor under the rows, as a new customer's is (NewContactForm). */
const DescriptionRow = ({ value, set }: { value: string; set: (description: string) => void }) => {
  const { t } = useTranslation('sales');
  const label = t('description', 'Description');

  return (
    <div className="flex flex-col gap-1.5 pt-2">
      <span className="flex items-center gap-1.5 text-xs font-medium text-accent-foreground">
        <FIELD_ICONS.description className="size-3.5" aria-hidden="true" />
        {label}
      </span>
      <Editor
        initialContent={value}
        onChange={set}
        scope="sales-deal-new.description"
        label={label}
        isHTML
      />
    </div>
  );
};

/** Who the deal is for, who works on it, and when it should close: rows as core's draft has. */
const PeopleRows = ({ draft, set }: { draft: Draft; set: (change: Partial<Draft>) => void }) => {
  const { t } = useTranslation('sales');
  const assignees = t('assignees', 'Assignees');

  return (
    <>
      <PanelFormRow label={t('customer', 'Customer')} icon={FIELD_ICONS.customer}>
        <ContactField
          type="customer"
          disabled={false}
          value={draft.customerId}
          onChange={(customerId) => set({ customerId })}
        />
      </PanelFormRow>
      <PanelFormRow label={t('company', 'Company')} icon={FIELD_ICONS.company}>
        <ContactField
          type="company"
          disabled={false}
          value={draft.companyId}
          onChange={(companyId) => set({ companyId })}
        />
      </PanelFormRow>
      <PanelFormRow label={assignees} icon={FIELD_ICONS.assignees}>
        <MembersPicker
          {...picker}
          empty={assignees}
          value={draft.assignedUserIds}
          onChange={(assignedUserIds) => set({ assignedUserIds })}
        />
      </PanelFormRow>
      <PanelFormRow label={t('close-date', 'Close date')} icon={FIELD_ICONS.closeDate}>
        <DatePicker
          placeholder="YYYY/MM/DD"
          value={draft.closeDate ?? undefined}
          defaultMonth={draft.closeDate ?? undefined}
          onChange={(date) => set({ closeDate: date instanceof Date ? date : null })}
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
    description: '',
  });

  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));
  const stageId = draft.stageId ?? placement.firstStage;

  const create = useMutation(
    orpc.deals.create.mutationOptions(useMutationHandlers([orpc.deals.key(), orpc.stages.key()])),
  );

  return (
    <form
      className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();

        if (!stageId || !draft.name.trim()) return;

        create.mutate({ ...draft, stageId }, { onSuccess: (deal) => onCreated(deal.id) });
      }}
    >
      <PanelFormLayout
        onCancel={onCancel}
        saving={create.isPending}
        saveLabel={t('create-deal', 'Create deal')}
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
            text="sm"
            onChange={(event) => set({ name: event.target.value })}
          />
        </PanelFormRow>
        <PanelFormRow label={t('pipeline', 'Pipeline')} icon={FIELD_ICONS.pipeline}>
          <Picker
            {...picker}
            label={t('pipeline', 'Pipeline')}
            placeholder={t('pipeline', 'Pipeline')}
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
        <DescriptionRow value={draft.description} set={(description) => set({ description })} />
      </PanelFormLayout>
    </form>
  );
};
