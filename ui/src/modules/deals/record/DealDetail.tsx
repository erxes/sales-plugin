import { useQuery } from '@tanstack/react-query';
import { PanelField, PanelSection, Spinner, Textarea, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { ContactField } from '~/components/Contact.tsx';
import { DateField, LabelsPicker, MembersPicker, PriorityPicker } from '~/components/pickers.tsx';
import { ErrorState } from '~/components/States.tsx';
import { StageSelect } from '~/components/StageSelect.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMoney } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import type { DealDetail as Deal, PipelineDetail } from '~/lib/types.ts';
import { useDebounced } from '~/lib/useDebounced.ts';
import { orpc } from '~/orpc.ts';
import { useDeal } from './dealRecord.ts';
import { useDealMutations } from './useDealMutations.ts';

type Change = Omit<Parameters<ReturnType<typeof useDealMutations>['update']['mutate']>[0], 'id'>;

type RowsProps = {
  deal: Deal;
  update: (change: Change) => void;
  disabled: boolean;
};

const ghost = (disabled: boolean) => ({ variant: 'ghost' as const, disabled, className: 'w-full' });

/** Who the deal is for and who works on it. */
const PeopleRows = ({ deal, update, disabled }: RowsProps) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <PanelField icon={FIELD_ICONS.assignees} label={t('assignees', 'Assignees')}>
        <MembersPicker
          {...ghost(disabled)}
          value={deal.assignedUserIds}
          onChange={(assignedUserIds) => update({ assignedUserIds })}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.customer} label={t('customer', 'Customer')}>
        <ContactField
          type="customer"
          disabled={disabled}
          value={deal.customerId}
          onChange={(customerId) => update({ customerId })}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.company} label={t('company', 'Company')}>
        <ContactField
          type="company"
          disabled={disabled}
          value={deal.companyId}
          onChange={(companyId) => update({ companyId })}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.department} label={t('departments', 'Departments')}>
        <TeamsPicker
          {...ghost(disabled)}
          kind="department"
          value={deal.departmentIds}
          onChange={(departmentIds) => update({ departmentIds })}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.branch} label={t('branches', 'Branches')}>
        <TeamsPicker
          {...ghost(disabled)}
          kind="branch"
          value={deal.branchIds}
          onChange={(branchIds) => update({ branchIds })}
        />
      </PanelField>
    </>
  );
};

/** Where the deal stands: stage, labels, priority, dates and amount. */
const StatusRows = ({
  deal,
  pipeline,
  update,
  disabled,
}: RowsProps & { pipeline: PipelineDetail }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const { move } = useDealMutations();

  return (
    <>
      <PanelField icon={FIELD_ICONS.stage} label={t('stage', 'Stage')}>
        <StageSelect
          flush
          stages={pipeline.stages}
          value={deal.stageId}
          disabled={disabled}
          onChange={(stageId) => move.mutate({ id: deal.id, stageId })}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.labels} label={t('labels', 'Labels')}>
        <LabelsPicker
          {...ghost(disabled)}
          labels={pipeline.labels}
          value={deal.labelIds}
          onChange={(labelIds) => update({ labelIds })}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.priority} label={t('priority', 'Priority')}>
        <PriorityPicker
          {...ghost(disabled)}
          value={deal.priority}
          onChange={(priority) => update({ priority })}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.date} label={t('start-date', 'Start date')}>
        <DateField
          {...ghost(disabled)}
          label={t('start-date', 'Start date')}
          value={deal.startDate}
          onChange={(startDate) => update({ startDate })}
          placeholder={t('none', 'None')}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.closeDate} label={t('close-date', 'Close date')}>
        <DateField
          {...ghost(disabled)}
          label={t('close-date', 'Close date')}
          value={deal.closeDate}
          onChange={(closeDate) => update({ closeDate })}
          placeholder={t('none', 'None')}
        />
      </PanelField>
      <PanelField icon={FIELD_ICONS.amount} label={t('amount', 'Amount')} cell={false}>
        <span className="px-2 text-xs tabular-nums">{money(deal.totalAmount, deal.currency)}</span>
      </PanelField>
    </>
  );
};

const Description = ({ deal, update, disabled }: RowsProps) => {
  const { t } = useTranslation('sales');
  const save = useDebounced((description: string) => update({ description }));

  return (
    <Textarea
      aria-label={t('description', 'Description')}
      placeholder={t('add-description', 'Add a description')}
      defaultValue={deal.description}
      disabled={disabled}
      rows={4}
      onChange={(event) => save(event.target.value)}
    />
  );
};

/** The Detail tab: the deal's fields as core's rows, each saved as it changes. */
export const DealDetail = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const deal = useDeal(contentId);
  const { update } = useDealMutations();

  const pipeline = useQuery({
    ...orpc.pipelines.get.queryOptions({ input: { id: deal.data?.pipelineId ?? '' } }),
    enabled: Boolean(deal.data),
  });

  if (deal.error) return <ErrorState error={deal.error} retry={() => void deal.refetch()} />;

  if (pipeline.error) {
    return <ErrorState error={pipeline.error} retry={() => void pipeline.refetch()} />;
  }

  if (!deal.data || !pipeline.data) return <Spinner area="lg" />;

  const rows = {
    deal: deal.data,
    disabled: !me.can('deal.manage'),
    update: (change: Change) => update.mutate({ id: contentId, ...change }),
  };

  return (
    <>
      <PanelSection title={t('deal', 'Deal')}>
        <StatusRows {...rows} pipeline={pipeline.data} />
      </PanelSection>
      <PanelSection title={t('people', 'People')}>
        <PeopleRows {...rows} />
      </PanelSection>
      <PanelSection title={t('description', 'Description')}>
        <Description {...rows} />
      </PanelSection>
    </>
  );
};
