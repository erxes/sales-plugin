import { useTranslation } from 'react-i18next';
import { Field } from '../../components/Field.tsx';
import { TeamSelect, TeamsPicker } from '../../components/teamPickers.tsx';
import type { PosDraft } from './posDraft.ts';

/** The branch and department the till sells for, and the branches whose stock it may sell. */
export const PosTeamFields = ({
  draft,
  set,
}: {
  draft: PosDraft;
  set: (change: Partial<PosDraft>) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <section className="grid gap-4 sm:grid-cols-2">
      <Field
        label={t('branch', 'Branch')}
        hint={t('pos-branch-hint', 'Orders taken here belong to it.')}
      >
        <TeamSelect
          kind="branch"
          variant="outline"
          className="w-full"
          value={draft.branchId}
          onChange={(branchId) => set({ branchId })}
        />
      </Field>
      <Field label={t('department', 'Department')}>
        <TeamSelect
          kind="department"
          variant="outline"
          className="w-full"
          value={draft.departmentId}
          onChange={(departmentId) => set({ departmentId })}
        />
      </Field>
      <Field label={t('pos-allow-branches', 'May sell stock of')}>
        <TeamsPicker
          kind="branch"
          variant="outline"
          className="w-full"
          label={t('pos-allow-branches', 'May sell stock of')}
          empty={t('own-branch-only', 'Its own branch only')}
          value={draft.allowBranchIds ?? []}
          onChange={(allowBranchIds) => set({ allowBranchIds })}
        />
      </Field>
    </section>
  );
};
