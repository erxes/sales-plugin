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
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { AssigneesField } from '~/components/Assignees.tsx';
import { ContactField } from '~/components/Contact.tsx';
import { LabelsPicker, PriorityPicker } from '~/components/pickers.tsx';
import { ErrorState } from '~/components/States.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { fromIsoDay, isoDayOf } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import type { DealDetail as Deal, PipelineDetail } from '~/lib/types.ts';
import { useDeal, useDealPipeline } from './dealRecord.ts';
import { StageHistory } from './StageHistory.tsx';
import { TimeRows } from './TimeRows.tsx';
import { useDealMutations } from './useDealMutations.ts';

type Change = Omit<Parameters<ReturnType<typeof useDealMutations>['update']['mutate']>[0], 'id'>;

type RowsProps = {
  deal: Deal;
  update: (change: Change) => void;
  disabled: boolean;
};

// Laid out as core lays out a customer's Detail tab: headed groups of rows, each value saved as it
// changes. The stage and number are under the deal's name (`DealSubtitle`), its amount in its key
// figures (`DealSummary`).

const field = (disabled: boolean) => ({ variant: 'field' as const, disabled });

/** An empty day in a panel row, as core shows a customer's birth date. */
const EmptyDayIcon = () => (
  <IconCalendar className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
);

/** The pipeline's labels on the deal: each with its colour. */
const LabelsField = ({
  deal,
  pipeline,
  update,
  disabled,
}: RowsProps & { pipeline: PipelineDetail }) => {
  const { t } = useTranslation('sales');
  const picked = pipeline.labels.filter((label) => deal.labelIds.includes(label.id));

  return (
    <PanelField icon={FIELD_ICONS.labels} label={t('labels', 'Labels')}>
      <LabelsPicker
        {...field(disabled)}
        labels={pipeline.labels}
        value={deal.labelIds}
        onChange={(labelIds) => update({ labelIds })}
        display={
          picked.length > 0 ? (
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
            <span className="flex items-center gap-1.5 text-muted-foreground">
              {!disabled && <IconPlus className="size-4" aria-hidden="true" />}
              {disabled ? t('no-labels', 'No labels') : t('add-labels', 'Add labels')}
            </span>
          )
        }
      />
    </PanelField>
  );
};

/** Who works on the deal, its labels and priority, and the teams it belongs to. */
const GeneralRows = ({
  deal,
  pipeline,
  update,
  disabled,
}: RowsProps & { pipeline: PipelineDetail }) => {
  const { t } = useTranslation('sales');
  const none = t('none', 'None');

  return (
    <PanelSection title={t('general', 'General')}>
      <PanelField icon={FIELD_ICONS.assignees} label={t('assignees', 'Assignees')} cell={false}>
        <AssigneesField
          disabled={disabled}
          value={deal.assignedUserIds}
          onChange={(assignedUserIds) => update({ assignedUserIds })}
        />
      </PanelField>
      <LabelsField deal={deal} pipeline={pipeline} update={update} disabled={disabled} />
      <PanelField
        icon={FIELD_ICONS.priority}
        label={t('priority', 'Priority')}
        placeholder={deal.priority ? undefined : none}
        empty={!deal.priority}
      >
        <PriorityPicker
          {...field(disabled)}
          value={deal.priority ?? null}
          onChange={(next) => update({ priority: next })}
        />
      </PanelField>
      <PanelField
        icon={FIELD_ICONS.department}
        label={t('departments', 'Departments')}
        placeholder={deal.departmentIds.length ? undefined : none}
        empty={!deal.departmentIds.length}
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
        label={t('branches', 'Branches')}
        placeholder={deal.branchIds.length ? undefined : none}
        empty={!deal.branchIds.length}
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

/** The customer and company the deal is for, each opening in core's panel. */
const ContactRows = ({ deal, update, disabled }: RowsProps) => {
  const { t } = useTranslation('sales');

  return (
    <PanelSection title={t('contacts', 'Contacts')}>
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

/** When the deal starts and should close, the time spent on it and what it waits for. */
const DateRows = ({ deal, update, disabled }: RowsProps) => {
  const { t } = useTranslation('sales');

  return (
    <PanelSection title={t('dates', 'Dates')}>
      <PanelField
        icon={FIELD_ICONS.date}
        label={t('start-date', 'Start date')}
        empty={!deal.startDate}
      >
        <DateField
          variant="field"
          disabled={disabled}
          aria-label={t('start-date', 'Start date')}
          value={isoDayOf(deal.startDate)}
          onSave={(day) => update({ startDate: fromIsoDay(day) })}
          placeholder={t('set-date', 'Set date')}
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
          placeholder={t('set-date', 'Set date')}
        >
          {!deal.closeDate && <EmptyDayIcon />}
        </DateField>
      </PanelField>
      <TimeRows deal={deal} disabled={disabled} />
    </PanelSection>
  );
};

/**
 * The Detail tab: the deal's description, then other plugins' sections on it (`recordExtensions`,
 * a repair shop's vehicle), given its customer and company, then its fields as core draws a
 * customer's.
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
      <div className="border-b px-4 py-1 empty:hidden">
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
      <GeneralRows {...rows} pipeline={pipeline.data} />
      <ContactRows {...rows} />
      <DateRows {...rows} />
      <StageHistory dealId={deal.data.id} />
    </>
  );
};
