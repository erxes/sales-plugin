import { Label } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  CompanyPicker,
  CustomerPicker,
  DateField,
  LabelsPicker,
  MembersPicker,
  PriorityPicker,
} from '../../components/pickers.tsx';
import { StageSelect } from '../../components/StageSelect.tsx';
import type { DealDetail, PipelineDetail } from '../../lib/types.ts';
import type { useDealMutations } from './useDealMutations.ts';

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <span className="grid grid-cols-[8rem_1fr] items-center gap-2">
    <Label className="text-xs font-normal text-muted-foreground">{label}</Label>
    <span className="min-w-0">{children}</span>
  </span>
);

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
  const update = (change: Omit<Parameters<typeof mutations.update.mutate>[0], 'id'>) =>
    mutations.update.mutate({ id: deal.id, ...change });
  const common = { variant: 'ghost' as const, disabled, className: 'w-full' };

  return (
    <div className="flex flex-col gap-1">
      <Row label={t('stage', 'Stage')}>
        <StageSelect
          flush
          stages={pipeline.stages}
          value={deal.stageId}
          disabled={disabled}
          onChange={(stageId) => mutations.move.mutate({ id: deal.id, stageId })}
        />
      </Row>
      <Row label={t('assignees', 'Assignees')}>
        <MembersPicker
          {...common}
          value={deal.assignedUserIds}
          onChange={(assignedUserIds) => update({ assignedUserIds })}
        />
      </Row>
      <Row label={t('customer', 'Customer')}>
        <CustomerPicker
          {...common}
          value={deal.customerId}
          onChange={(customerId) => update({ customerId })}
        />
      </Row>
      <Row label={t('company', 'Company')}>
        <CompanyPicker
          {...common}
          value={deal.companyId}
          onChange={(companyId) => update({ companyId })}
        />
      </Row>
      <Row label={t('labels', 'Labels')}>
        <LabelsPicker
          {...common}
          labels={pipeline.labels}
          value={deal.labelIds}
          onChange={(labelIds) => update({ labelIds })}
        />
      </Row>
      <Row label={t('priority', 'Priority')}>
        <PriorityPicker
          {...common}
          value={deal.priority}
          onChange={(priority) => update({ priority })}
        />
      </Row>
      <Row label={t('start-date', 'Start date')}>
        <DateField
          value={deal.startDate}
          onChange={(startDate) => update({ startDate })}
          placeholder={t('none', 'None')}
        />
      </Row>
      <Row label={t('close-date', 'Close date')}>
        <DateField
          value={deal.closeDate}
          onChange={(closeDate) => update({ closeDate })}
          placeholder={t('none', 'None')}
        />
      </Row>
    </div>
  );
};
