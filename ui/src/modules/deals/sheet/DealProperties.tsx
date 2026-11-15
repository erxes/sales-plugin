import { useTranslation } from 'react-i18next';
import { FormRow } from '~/components/FormSheet.tsx';
import { ContactField } from '~/components/Contact.tsx';
import { DateField, LabelsPicker, MembersPicker, PriorityPicker } from '~/components/pickers.tsx';
import { StageSelect } from '~/components/StageSelect.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { DealDetail, PipelineDetail } from '~/lib/types.ts';
import type { useDealMutations } from './useDealMutations.ts';

type Change = Omit<Parameters<ReturnType<typeof useDealMutations>['update']['mutate']>[0], 'id'>;

/** The deal's customer and company: chips that open them in core's panel, a picker to change. */
const ContactRows = ({
  deal,
  update,
  disabled,
}: {
  deal: DealDetail;
  update: (change: Change) => void;
  disabled: boolean;
}) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <FormRow icon={FIELD_ICONS.customer} label={t('customer', 'Customer')}>
        <ContactField
          type="customer"
          disabled={disabled}
          value={deal.customerId}
          onChange={(customerId) => update({ customerId })}
        />
      </FormRow>
      <FormRow icon={FIELD_ICONS.company} label={t('company', 'Company')}>
        <ContactField
          type="company"
          disabled={disabled}
          value={deal.companyId}
          onChange={(companyId) => update({ companyId })}
        />
      </FormRow>
    </>
  );
};

/** The departments and branches the deal belongs to. */
const TeamRows = ({
  deal,
  update,
  disabled,
}: {
  deal: DealDetail;
  update: (change: Change) => void;
  disabled: boolean;
}) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <FormRow icon={FIELD_ICONS.department} label={t('departments', 'Departments')}>
        <TeamsPicker
          kind="department"
          variant="ghost"
          className="w-full"
          disabled={disabled}
          value={deal.departmentIds}
          onChange={(departmentIds) => update({ departmentIds })}
        />
      </FormRow>
      <FormRow icon={FIELD_ICONS.branch} label={t('branches', 'Branches')}>
        <TeamsPicker
          kind="branch"
          variant="ghost"
          className="w-full"
          disabled={disabled}
          value={deal.branchIds}
          onChange={(branchIds) => update({ branchIds })}
        />
      </FormRow>
    </>
  );
};

/** The deal's stage, people, labels and dates, each saved as it changes. */
export const DealProperties = ({
  deal,
  pipeline,
  mutations,
  disabled,
}: {
  deal: DealDetail;
  pipeline: PipelineDetail;
  mutations: ReturnType<typeof useDealMutations>;
  disabled: boolean;
}) => {
  const { t } = useTranslation('sales');
  const update = (change: Change) => mutations.update.mutate({ id: deal.id, ...change });
  const common = { variant: 'ghost' as const, disabled, className: 'w-full' };

  return (
    <div className="flex flex-col gap-1">
      <FormRow icon={FIELD_ICONS.stage} label={t('stage', 'Stage')}>
        <StageSelect
          flush
          stages={pipeline.stages}
          value={deal.stageId}
          disabled={disabled}
          onChange={(stageId) => mutations.move.mutate({ id: deal.id, stageId })}
        />
      </FormRow>
      <FormRow icon={FIELD_ICONS.assignees} label={t('assignees', 'Assignees')}>
        <MembersPicker
          {...common}
          value={deal.assignedUserIds}
          onChange={(assignedUserIds) => update({ assignedUserIds })}
        />
      </FormRow>
      <ContactRows deal={deal} update={update} disabled={disabled} />
      <TeamRows deal={deal} update={update} disabled={disabled} />
      <FormRow icon={FIELD_ICONS.labels} label={t('labels', 'Labels')}>
        <LabelsPicker
          {...common}
          labels={pipeline.labels}
          value={deal.labelIds}
          onChange={(labelIds) => update({ labelIds })}
        />
      </FormRow>
      <FormRow icon={FIELD_ICONS.priority} label={t('priority', 'Priority')}>
        <PriorityPicker
          {...common}
          value={deal.priority}
          onChange={(priority) => update({ priority })}
        />
      </FormRow>
      <FormRow icon={FIELD_ICONS.date} label={t('start-date', 'Start date')}>
        <DateField
          {...common}
          label={t('start-date', 'Start date')}
          value={deal.startDate}
          onChange={(startDate) => update({ startDate })}
          placeholder={t('none', 'None')}
        />
      </FormRow>
      <FormRow icon={FIELD_ICONS.closeDate} label={t('close-date', 'Close date')}>
        <DateField
          {...common}
          label={t('close-date', 'Close date')}
          value={deal.closeDate}
          onChange={(closeDate) => update({ closeDate })}
          placeholder={t('none', 'None')}
        />
      </FormRow>
    </div>
  );
};
