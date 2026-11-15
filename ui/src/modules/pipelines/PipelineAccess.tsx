import { IconEyeOff, IconUserShield, IconUsersGroup } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { FormRow, FormSection, SwitchRow } from '~/components/FormSheet.tsx';
import { MembersPicker } from '~/components/pickers.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { PipelineDraft } from './pipelineDraft.ts';

/** Who sees the pipeline, and whose deals they see in it. */
export const PipelineAccess = ({
  draft,
  set,
}: {
  draft: PipelineDraft;
  set: (change: Partial<PipelineDraft>) => void;
}) => {
  const { t } = useTranslation('sales');
  const isPrivate = draft.visibility === 'private';

  return (
    <FormSection title={t('access', 'Access')}>
      <SwitchRow
        label={t('private', 'Private')}
        icon={IconEyeOff}
        hint={t('private-hint', 'Only its members and the departments and branches below see it.')}
        checked={isPrivate}
        onChange={(checked) => set({ visibility: checked ? 'private' : 'public' })}
      />
      {isPrivate && (
        <FormRow label={t('members', 'Members')} icon={FIELD_ICONS.members}>
          <MembersPicker
            variant="outline"
            className="w-full"
            label={t('members', 'Members')}
            value={draft.memberIds ?? []}
            onChange={(memberIds) => set({ memberIds })}
          />
        </FormRow>
      )}
      <FormRow
        label={t('departments', 'Departments')}
        icon={FIELD_ICONS.department}
        hint={t('pipeline-departments-hint', 'Their supervisors see their members’ deals.')}
      >
        <TeamsPicker
          kind="department"
          variant="outline"
          className="w-full"
          value={draft.departmentIds ?? []}
          onChange={(departmentIds) => set({ departmentIds })}
        />
      </FormRow>
      <FormRow label={t('branches', 'Branches')} icon={FIELD_ICONS.branch}>
        <TeamsPicker
          kind="branch"
          variant="outline"
          className="w-full"
          value={draft.branchIds ?? []}
          onChange={(branchIds) => set({ branchIds })}
        />
      </FormRow>
      <SwitchRow
        label={t('own-deals', 'Own deals')}
        icon={IconUserShield}
        text={t('only-own-deals', 'Members see only their own deals')}
        checked={draft.onlyOwnDeals ?? false}
        onChange={(onlyOwnDeals) => set({ onlyOwnDeals })}
      />
      <SwitchRow
        label={t('team-deals', 'Team deals')}
        icon={IconUsersGroup}
        text={t('only-team-deals', 'Members see only their departments’ deals')}
        checked={draft.onlyTeamDeals ?? false}
        onChange={(onlyTeamDeals) => set({ onlyTeamDeals })}
      />
    </FormSection>
  );
};
