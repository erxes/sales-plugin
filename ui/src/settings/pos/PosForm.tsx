import { useMutation } from '@tanstack/react-query';
import { Button, Spinner, useConfirm } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { paths } from '../../layout/paths.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { PosDetail } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { PaymentTypesEditor } from './PaymentTypesEditor.tsx';
import { GeneralFields, RuleFields, TillFields } from './PosFields.tsx';
import { PosTeamFields } from './PosTeamFields.tsx';
import { draftOf, type PosDraft } from './posDraft.ts';

/** The POS's settings and payments, saved together; and removing the POS. */
export const PosForm = ({ pos }: { pos: PosDetail }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();
  const { confirm } = useConfirm();
  const [draft, setDraft] = useState(() => draftOf(pos));
  const set = (change: Partial<PosDraft>) => setDraft((current) => ({ ...current, ...change }));
  const keys = [orpc.pos.key()];
  const save = useMutation(orpc.pos.update.mutationOptions(useMutationHandlers(keys)));

  const remove = useMutation(
    orpc.pos.remove.mutationOptions(
      useMutationHandlers(keys, () => void navigate(paths.settingsPosList)),
    ),
  );

  const payments = draft.paymentTypes ?? [];

  const valid =
    draft.name.trim() && payments.every((payment) => payment.type.trim() && payment.title.trim());

  return (
    <form
      className="flex max-w-3xl flex-col gap-8"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate(draft);
      }}
    >
      <GeneralFields draft={draft} set={set} />
      <PosTeamFields draft={draft} set={set} />
      <TillFields draft={draft} set={set} />
      <PaymentTypesEditor payments={payments} onChange={(paymentTypes) => set({ paymentTypes })} />
      <RuleFields draft={draft} set={set} />
      <span className="flex gap-2">
        <Button type="submit" disabled={!valid || save.isPending}>
          {save.isPending && <Spinner size="sm" />}
          {t('save', 'Save')}
        </Button>
        <Button
          type="button"
          variant="destructive"
          className="ml-auto"
          onClick={() =>
            void confirm({
              message: t('remove-pos-confirm', 'Delete {{name}}? A POS that took orders stays.', {
                name: pos.name,
              }),
            }).then(() => remove.mutate({ id: pos.id }))
          }
        >
          {t('delete-pos', 'Delete POS')}
        </Button>
      </span>
    </form>
  );
};
