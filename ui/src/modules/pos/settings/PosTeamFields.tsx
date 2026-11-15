import { useTranslation } from 'react-i18next';
import { FormRow, FormSection } from '~/components/FormSheet.tsx';
import { TeamSelect, TeamsPicker } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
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
    <FormSection title={t('pos-teams', 'Branch and department')}>
      <FormRow
        label={t('branch', 'Branch')}
        hint={t('pos-branch-hint', 'Orders taken here belong to it.')}
        icon={FIELD_ICONS.branch}
      >
        <TeamSelect
          kind="branch"
          variant="outline"
          className="w-full"
          value={draft.branchId}
          onChange={(branchId) => set({ branchId })}
        />
      </FormRow>
      <FormRow label={t('department', 'Department')} icon={FIELD_ICONS.department}>
        <TeamSelect
          kind="department"
          variant="outline"
          className="w-full"
          value={draft.departmentId}
          onChange={(departmentId) => set({ departmentId })}
        />
      </FormRow>
      <FormRow label={t('pos-allow-branches', 'May sell stock of')} icon={FIELD_ICONS.branch}>
        <TeamsPicker
          kind="branch"
          variant="outline"
          className="w-full"
          label={t('pos-allow-branches', 'May sell stock of')}
          empty={t('own-branch-only', 'Its own branch only')}
          value={draft.allowBranchIds ?? []}
          onChange={(allowBranchIds) => set({ allowBranchIds })}
        />
      </FormRow>
    </FormSection>
  );
};
