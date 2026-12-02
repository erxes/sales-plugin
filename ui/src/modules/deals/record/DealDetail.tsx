import { IconCalendar, IconPlus } from '@tabler/icons-react';
import {
  Badge,
  DateField,
  PanelDescriptionField,
  PanelField,
  PanelSection,
  RecordExtensions,
  Spinner,
  type TRecordSlotProps,
  useMoney,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AssigneesField } from '~/components/Assignees.tsx';
import { ContactField } from '~/components/Contact.tsx';
import { LabelsPicker, PriorityPicker } from '~/components/pickers.tsx';
import { Picker } from '~/components/Picker.tsx';
import { ErrorState } from '~/components/States.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { fromIsoDay, isoDayOf } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import type { DealDetail as Deal, PipelineDetail } from '~/lib/types.ts';
import { useStageOptions } from '@/deals/stageMoves.tsx';
import { stagesFor, useDeal, useDealPipeline } from './dealRecord.ts';
import { DealSummary } from './DealSummary.tsx';
import { StageHistory } from './StageHistory.tsx';
import { TimeRows } from './TimeRows.tsx';
import { useDealMutations } from './useDealMutations.ts';

type Change = Omit<Parameters<ReturnType<typeof useDealMutations>['update']['mutate']>[0], 'id'>;

type RowsProps = {
  deal: Deal;
  update: (change: Change) => void;
  disabled: boolean;
};

// Laid out as core lays out a customer's Detail tab (CustomerPanelDetail): small headed groups
// of label/value rows in one block, the description under them, then Labels as its own section
// the way a customer's Tags are. Values edit in place, each saved as it changes.

const field = (disabled: boolean) => ({ variant: 'field' as const, disabled });

/** An empty day in a panel row, as core shows a customer's birth date. */
const EmptyDayIcon = () => (
  <IconCalendar className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
);

/** A value that isn't edited here, in a row's value column. */
const ReadOnly = ({ children }: { children: React.ReactNode }) => (
  <span className="block truncate px-2 tabular-nums">{children}</span>
);

/** Who works on the deal, its number, where it stands and what it is worth. */
const GeneralRows = ({
  deal,
  pipeline,
  update,
  disabled,
}: RowsProps & { pipeline: PipelineDetail }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const { move } = useDealMutations();
  const stageOptions = useStageOptions(deal.stageId, stagesFor(pipeline, deal));
  const assignees = t('assignees', 'Assignees');
  const priority = t('priority', 'Priority');

  return (
    <PanelSection title={t('general', 'General')} nested>
      <PanelField icon={FIELD_ICONS.assignees} label={assignees} cell={false}>
        <AssigneesField
          disabled={disabled}
          value={deal.assignedUserIds}
          onChange={(assignedUserIds) => update({ assignedUserIds })}
        />
      </PanelField>
      {/* Once the panel is wide enough, the header shows the number. */}
      {deal.number && (
        <div className="contents @lg/record-panel:hidden">
          <PanelField icon={FIELD_ICONS.number} label={t('number', 'Number')} cell={false}>
            <span className="block truncate px-2 text-xs">{deal.number}</span>
          </PanelField>
        </div>
      )}
      <PanelField icon={FIELD_ICONS.stage} label={t('stage', 'Stage')}>
        <Picker
          {...field(disabled)}
          label={t('stage', 'Stage')}
          value={deal.stageId}
          onChange={(stageId) => {
            if (stageId && stageId !== deal.stageId) move.mutate({ id: deal.id, stageId });
          }}
          options={stageOptions}
        />
      </PanelField>
      <PanelField
        icon={FIELD_ICONS.priority}
        label={priority}
        placeholder={deal.priority ? undefined : priority}
      >
        <PriorityPicker
          {...field(disabled)}
          value={deal.priority ?? null}
          onChange={(next) => update({ priority: next })}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.amount} label={t('amount', 'Amount')}>
        <ReadOnly>{money(deal.totalAmount, deal.currency)}</ReadOnly>
      </PanelField>
    </PanelSection>
  );
};

/** The customer and company the deal is for, each opening in core's panel. */
const ContactRows = ({ deal, update, disabled }: RowsProps) => {
  const { t } = useTranslation('sales');

  return (
    <PanelSection title={t('contacts', 'Contacts')} nested>
      <PanelField icon={FIELD_ICONS.customer} label={t('customer', 'Customer')} cell={false}>
        <ContactField
          type="customer"
          disabled={disabled}
          value={deal.customerId}
          onChange={(customerId) => update({ customerId })}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.company} label={t('company', 'Company')} cell={false}>
        <ContactField
          type="company"
          disabled={disabled}
          value={deal.companyId}
          onChange={(companyId) => update({ companyId })}
        />
      </PanelField>
    </PanelSection>
  );
};

/** When the deal starts and should close. */
const DateRows = ({ deal, update, disabled }: RowsProps) => {
  const { t } = useTranslation('sales');

  return (
    <PanelSection title={t('dates', 'Dates')} nested>
      <PanelField icon={FIELD_ICONS.date} label={t('start-date', 'Start date')}>
        <DateField
          variant="field"
          disabled={disabled}
          aria-label={t('start-date', 'Start date')}
          value={isoDayOf(deal.startDate)}
          onSave={(day) => update({ startDate: fromIsoDay(day) })}
          placeholder="YYYY/MM/DD"
        >
          {!deal.startDate && <EmptyDayIcon />}
        </DateField>
      </PanelField>
      <PanelField icon={FIELD_ICONS.closeDate} label={t('close-date', 'Close date')}>
        <DateField
          variant="field"
          disabled={disabled}
          aria-label={t('close-date', 'Close date')}
          value={isoDayOf(deal.closeDate)}
          onSave={(day) => update({ closeDate: fromIsoDay(day) })}
          placeholder="YYYY/MM/DD"
        >
          {!deal.closeDate && <EmptyDayIcon />}
        </DateField>
      </PanelField>
    </PanelSection>
  );
};

/** The departments and branches the deal belongs to. */
const TeamRows = ({ deal, update, disabled }: RowsProps) => {
  const { t } = useTranslation('sales');
  const departments = t('departments', 'Departments');
  const branches = t('branches', 'Branches');

  return (
    <PanelSection title={t('team', 'Team')} nested>
      <PanelField
        icon={FIELD_ICONS.department}
        label={departments}
        placeholder={deal.departmentIds.length ? undefined : departments}
      >
        <TeamsPicker
          {...field(disabled)}
          kind="department"
          value={deal.departmentIds}
          onChange={(departmentIds) => update({ departmentIds })}
        />
      </PanelField>
      <PanelField
        icon={FIELD_ICONS.branch}
        label={branches}
        placeholder={deal.branchIds.length ? undefined : branches}
      >
        <TeamsPicker
          {...field(disabled)}
          kind="branch"
          value={deal.branchIds}
          onChange={(branchIds) => update({ branchIds })}
        />
      </PanelField>
    </PanelSection>
  );
};

/** The pipeline's labels on the deal, as a section like a customer's Tags. */
const LabelsSection = ({
  deal,
  pipeline,
  update,
  disabled,
}: RowsProps & { pipeline: PipelineDetail }) => {
  const { t } = useTranslation('sales');
  const picked = pipeline.labels.filter((label) => deal.labelIds.includes(label.id));

  return (
    <PanelSection title={t('labels', 'Labels')}>
      <LabelsPicker
        {...field(disabled)}
        labels={pipeline.labels}
        value={deal.labelIds}
        onChange={(labelIds) => update({ labelIds })}
        display={
          picked.length ? (
            <span className="flex min-w-0 items-center gap-1 overflow-hidden">
              {picked.map((label) => (
                <Badge key={label.id} variant="secondary" className="shrink-0">
                  <span
                    className="size-2 rounded-full bg-(--label-color)"
                    style={{ '--label-color': label.color }}
                  />
                  {label.name}
                </Badge>
              ))}
            </span>
          ) : (
            <span className="flex items-center gap-1.5 text-xs text-muted-foreground">
              <IconPlus className="size-3.5" aria-hidden="true" />
              {t('add-labels', 'Add labels')}
            </span>
          )
        }
      />
    </PanelSection>
  );
};

/**
 * The Detail tab: other plugins' sections on the deal first (`recordExtensions`, a repair shop's
 * vehicle), given its customer and company, then the deal's fields as core draws a customer's.
 */
export const DealDetail = ({ contentType, contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const deal = useDeal(contentId);
  const { update } = useDealMutations();

  const pipeline = useDealPipeline(deal.data);

  if (deal.error) return <ErrorState error={deal.error} retry={() => void deal.refetch()} />;

  if (pipeline.error) {
    return <ErrorState error={pipeline.error} retry={() => void pipeline.refetch()} />;
  }

  if (!deal.data || !pipeline.data) return <Spinner area="lg" />;

  const disabled = !me.can('deal.manage');

  const rows = {
    deal: deal.data,
    disabled,
    update: (change: Change) => update.mutate({ id: contentId, ...change }),
  };

  return (
    <>
      <DealSummary contentType={contentType} contentId={contentId} />
      {/* The deal's customer and company go with it: a repair shop offers their cars, and a car
          picked for a deal with no customer gives it the car's driver. */}
      <RecordExtensions
        contentType={contentType}
        contentId={contentId}
        contacts={{
          customerId: deal.data.customerId,
          companyId: deal.data.companyId,
          onChange: disabled ? undefined : rows.update,
        }}
      />
      <div className="border-b px-3 pb-2">
        <GeneralRows {...rows} pipeline={pipeline.data} />
        <ContactRows {...rows} />
        <DateRows {...rows} />
        <TimeRows deal={deal.data} disabled={disabled} />
        <TeamRows {...rows} />
        {/* Core moves a customer's description to its own tab on the full page; a plugin's
            tabs show in the panel too, so the deal keeps it here on both. */}
        <PanelDescriptionField
          key={deal.data.id}
          label={t('description', 'Description')}
          value={deal.data.description}
          scope={`sales-deal.${deal.data.id}.description`}
          readonly={disabled}
          isHTML
          onSave={(description) => rows.update({ description })}
        />
      </div>
      <LabelsSection {...rows} pipeline={pipeline.data} />
      <StageHistory dealId={deal.data.id} />
    </>
  );
};
