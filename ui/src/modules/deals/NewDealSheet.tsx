import { useMutation } from '@tanstack/react-query';
import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormRow, FormSheet } from '~/components/FormSheet.tsx';
import { CompanyPicker, CustomerPicker, DateField, MembersPicker } from '~/components/pickers.tsx';
import { StageSelect } from '~/components/StageSelect.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { Stage } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Draft = {
  name: string;
  stageId: string;
  customerId: string | null;
  companyId: string | null;
  assignedUserIds: string[];
  closeDate: Date | null;
};

type Contact = { customerId: string | null; companyId: string | null };

const blankDraft = (stageId: string, contact: Contact | undefined): Draft => ({
  name: '',
  stageId,
  customerId: contact?.customerId ?? null,
  companyId: contact?.companyId ?? null,
  assignedUserIds: [],
  closeDate: null,
});

/** A new deal (`?deal=new`, in `?stage=` when a column's add opened it); it opens once made. */
export const NewDealSheet = ({
  stages,
  stageId,
  contact,
  onClose,
  onCreated,
}: {
  stages: Pick<Stage, 'id' | 'name' | 'archivedAt'>[];
  stageId: string;
  /** Filled in when the form opened from a customer's or company's panel. */
  contact?: Contact;
  onClose: () => void;
  onCreated: (id: string) => void;
}) => {
  const { t } = useTranslation('sales');

  const [draft, setDraft] = useState(() => blankDraft(stageId, contact));

  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));

  const create = useMutation(
    orpc.deals.create.mutationOptions(useMutationHandlers([orpc.deals.key(), orpc.stages.key()])),
  );

  const picker = { variant: 'outline' as const, className: 'w-full' };

  return (
    <FormSheet
      title={t('new-deal', 'New deal')}
      saving={create.isPending}
      canSave={Boolean(draft.name.trim() && draft.stageId)}
      onSave={() => create.mutate(draft, { onSuccess: (deal) => onCreated(deal.id) })}
      onClose={onClose}
    >
      <FormRow id="deal-name" label={t('name', 'Name')} icon={FIELD_ICONS.name} required>
        <Input
          id="deal-name"
          required
          maxLength={500}
          value={draft.name}
          onChange={(event) => set({ name: event.target.value })}
        />
      </FormRow>
      <FormRow label={t('stage', 'Stage')} icon={FIELD_ICONS.stage}>
        <StageSelect
          stages={stages}
          value={draft.stageId}
          onChange={(next) => set({ stageId: next })}
        />
      </FormRow>
      <FormRow label={t('customer', 'Customer')} icon={FIELD_ICONS.customer}>
        <CustomerPicker
          {...picker}
          value={draft.customerId}
          onChange={(customerId) => set({ customerId })}
        />
      </FormRow>
      <FormRow label={t('company', 'Company')} icon={FIELD_ICONS.company}>
        <CompanyPicker
          {...picker}
          value={draft.companyId}
          onChange={(companyId) => set({ companyId })}
        />
      </FormRow>
      <FormRow label={t('assignees', 'Assignees')} icon={FIELD_ICONS.assignees}>
        <MembersPicker
          {...picker}
          value={draft.assignedUserIds}
          onChange={(assignedUserIds) => set({ assignedUserIds })}
        />
      </FormRow>
      <FormRow label={t('close-date', 'Close date')} icon={FIELD_ICONS.closeDate}>
        <DateField
          {...picker}
          label={t('close-date', 'Close date')}
          value={draft.closeDate}
          onChange={(closeDate) => set({ closeDate })}
          placeholder={t('none', 'None')}
        />
      </FormRow>
    </FormSheet>
  );
};
