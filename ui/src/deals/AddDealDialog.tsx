import { useMutation } from '@tanstack/react-query';
import { Button, Dialog, Input, Label, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { CompanyPicker, CustomerPicker, DateField, MembersPicker } from '../components/pickers.tsx';
import { StageSelect } from '../components/StageSelect.tsx';
import { useMutationHandlers } from '../lib/mutations.ts';
import type { Stage } from '../lib/types.ts';
import { orpc } from '../orpc.ts';

type Draft = {
  name: string;
  stageId: string;
  customerId: string | null;
  companyId: string | null;
  assignedUserIds: string[];
  closeDate: Date | null;
};

const DraftFields = ({
  stages,
  draft,
  set,
}: {
  stages: Pick<Stage, 'id' | 'name' | 'archivedAt'>[];
  draft: Draft;
  set: (change: Partial<Draft>) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <span className="grid grid-cols-2 gap-2">
      <StageSelect stages={stages} value={draft.stageId} onChange={(stageId) => set({ stageId })} />
      <CustomerPicker
        variant="outline"
        value={draft.customerId}
        onChange={(customerId) => set({ customerId })}
      />
      <CompanyPicker
        variant="outline"
        value={draft.companyId}
        onChange={(companyId) => set({ companyId })}
      />
      <MembersPicker
        variant="outline"
        value={draft.assignedUserIds}
        onChange={(assignedUserIds) => set({ assignedUserIds })}
      />
      <DateField
        value={draft.closeDate}
        onChange={(closeDate) => set({ closeDate })}
        placeholder={t('close-date', 'Close date')}
      />
    </span>
  );
};

/** A new deal in `stageId`; the deal opens once it is made. */
export const AddDealDialog = ({
  stages,
  stageId,
  onClose,
  onCreated,
}: {
  stages: Pick<Stage, 'id' | 'name' | 'archivedAt'>[];
  stageId: string;
  onClose: () => void;
  onCreated: (id: string) => void;
}) => {
  const { t } = useTranslation('sales');

  const [draft, setDraft] = useState<Draft>({
    name: '',
    stageId,
    customerId: null,
    companyId: null,
    assignedUserIds: [],
    closeDate: null,
  });

  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));

  const create = useMutation(
    orpc.deals.create.mutationOptions(useMutationHandlers([orpc.deals.key(), orpc.stages.key()])),
  );

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content className="max-w-lg">
        <Dialog.Header>
          <Dialog.Title>{t('new-deal', 'New deal')}</Dialog.Title>
          <Dialog.Description className="sr-only">{t('new-deal', 'New deal')}</Dialog.Description>
        </Dialog.Header>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();
            create.mutate(draft, { onSuccess: (deal) => onCreated(deal.id) });
          }}
        >
          <span className="flex flex-col gap-1.5">
            <Label htmlFor="deal-name">{t('name', 'Name')}</Label>
            <Input
              id="deal-name"
              required
              maxLength={500}
              value={draft.name}
              onChange={(event) => set({ name: event.target.value })}
            />
          </span>
          <DraftFields stages={stages} draft={draft} set={set} />
          <Dialog.Footer>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={create.isPending || !draft.name.trim()}>
              {create.isPending && <Spinner size="sm" />}
              {t('create', 'Create')}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
};
