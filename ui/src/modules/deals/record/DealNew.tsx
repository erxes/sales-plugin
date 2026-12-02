import { useMutation, useQuery } from '@tanstack/react-query';
import {
  DateField,
  Editor,
  Input,
  PanelFormLayout,
  PanelFormRow,
  type TDataValue,
  type TRecordDraftProps,
  type TRecordExtensionContacts,
  useDraftExtensions,
} from 'erxes-ui';
import { useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Picker } from '~/components/Picker.tsx';
import { ContactField } from '~/components/Contact.tsx';
import { MembersPicker } from '~/components/pickers.tsx';
import { StageSelect } from '~/components/StageSelect.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { fromIsoDay, isoDayOf } from '~/lib/format.ts';
import type { Deal } from '~/lib/types.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { FieldRows } from '~/modules/fields/FieldRows.tsx';
import { client, orpc } from '~/orpc.ts';
import { DEAL_TIMELINE, DEAL_TYPE } from './dealRecord.ts';

/** What an opener may start a deal with: the board's column, or a contact's panel. */
const Defaults = z
  .object({
    pipelineId: z.string(),
    stageId: z.string(),
    customerId: z.string().nullable(),
    companyId: z.string().nullable(),
  })
  .partial();

/** The deal's first fields; no stage until the member or the opener picks one. */
type Draft = Pick<
  Deal,
  'name' | 'customerId' | 'companyId' | 'assignedUserIds' | 'closeDate' | 'description'
> & { stageId: string | null; properties: Record<string, TDataValue> };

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
    stagesLoading: stages.isPending,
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
        <DateField
          aria-label={t('close-date', 'Close date')}
          placeholder={t('none', 'None')}
          value={isoDayOf(draft.closeDate)}
          onSave={(day) => set({ closeDate: fromIsoDay(day) })}
        />
      </PanelFormRow>
    </>
  );
};

type Placement = ReturnType<typeof usePlacement>;

type Translate = ReturnType<typeof useTranslation>['t'];

type DraftErrors = { name?: string; pipeline?: string; stage?: string };

/** What stops Save, under the row that needs it, instead of the browser's bubble. */
const draftErrors = (
  t: Translate,
  name: string,
  placement: Placement,
  stageId: string | null,
): DraftErrors => ({
  name: name.trim() ? undefined : t('name-needed', 'A name is needed'),
  pipeline:
    placement.loading || placement.pipelineId
      ? undefined
      : t('pipeline-needed', 'Add a pipeline in Settings first'),
  stage:
    !placement.pipelineId || stageId || placement.stagesLoading
      ? undefined
      : t('no-open-stage', 'This pipeline has no open stage'),
});

/** Where the deal goes: a pipeline, then one of its open stages. */
const PlacementRows = ({
  placement,
  stageId,
  errors,
  onStage,
}: {
  placement: Placement;
  stageId: string | null;
  errors: DraftErrors;
  onStage: (stageId: string | null) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <PanelFormRow
        label={t('pipeline', 'Pipeline')}
        icon={FIELD_ICONS.pipeline}
        required
        error={errors.pipeline}
      >
        <Picker
          {...picker}
          label={t('pipeline', 'Pipeline')}
          placeholder={t('pipeline', 'Pipeline')}
          loading={placement.loading}
          value={placement.pipelineId}
          onChange={(pipelineId) => {
            placement.setPipelineId(pipelineId);
            onStage(null);
          }}
          options={placement.pipelines}
        />
      </PanelFormRow>
      <PanelFormRow
        label={t('stage', 'Stage')}
        icon={FIELD_ICONS.stage}
        required
        error={errors.stage}
      >
        <StageSelect
          stages={placement.stages}
          value={stageId ?? ''}
          disabled={!placement.pipelineId}
          onChange={onStage}
        />
      </PanelFormRow>
    </>
  );
};

/**
 * Creates the deal, then saves other plugins' sections on it (`recordExtensions`), so the panel
 * shows the deal with them; Save stays busy until both are done.
 */
const useCreateDeal = (defaults: Record<string, unknown>, contacts: TRecordExtensionContacts) => {
  const extensions = useDraftExtensions(DEAL_TYPE, defaults, contacts);

  const create = useMutation({
    ...orpc.deals.create.mutationOptions(
      useMutationHandlers([orpc.deals.key(), orpc.stages.key()]),
    ),
    mutationFn: async (input: Parameters<typeof client.deals.create>[0]) => {
      const deal = await client.deals.create(input);

      await extensions.save(deal.id);

      return deal;
    },
  });

  return { create, sections: extensions.sections };
};

/**
 * A new deal in core's side panel, under its "New deal" header: from a stage's add (that stage),
 * from a customer's or company's Deals tab (that contact), the page's Add deal, or another
 * plugin's page (a car's). Other plugins' sections (`recordExtensions`) sit among its rows and
 * save once the deal exists, before the panel shows it.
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
    properties: {},
  });

  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));

  // Other plugins' sections see the customer and company as they are picked, and may pick them:
  // a repair shop's car brings its driver.
  const { create, sections } = useCreateDeal(defaults, {
    customerId: draft.customerId,
    companyId: draft.companyId,
    onChange: set,
  });

  const [submitted, setSubmitted] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const stageId = draft.stageId ?? placement.firstStage;

  const errors = submitted ? draftErrors(t, draft.name, placement, stageId) : {};

  return (
    <form
      noValidate
      className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);

        if (!draft.name.trim()) nameInput.current?.focus();

        if (!stageId || !draft.name.trim()) return;

        create.mutate({ ...draft, stageId }, { onSuccess: (deal) => onCreated(deal.id) });
      }}
    >
      <PanelFormLayout
        onCancel={onCancel}
        saving={create.isPending}
        saveLabel={t('create-deal', 'Create deal')}
      >
        <PanelFormRow
          label={t('name', 'Name')}
          icon={FIELD_ICONS.name}
          required
          htmlFor="deal-name"
          error={errors.name}
        >
          <Input
            ref={nameInput}
            id="deal-name"
            aria-invalid={Boolean(errors.name)}
            maxLength={500}
            placeholder={t('name', 'Name')}
            value={draft.name}
            variant="bordered"
            text="sm"
            onChange={(event) => set({ name: event.target.value })}
          />
        </PanelFormRow>
        <PlacementRows
          placement={placement}
          stageId={stageId}
          errors={errors}
          onStage={(next) => set({ stageId: next })}
        />
        <PeopleRows draft={draft} set={set} />
        <FieldRows
          recordType={DEAL_TIMELINE}
          appliesTo={{}}
          values={draft.properties}
          onChange={(properties) => set({ properties })}
        />
        {sections}
        <DescriptionRow value={draft.description} set={(description) => set({ description })} />
      </PanelFormLayout>
    </form>
  );
};
