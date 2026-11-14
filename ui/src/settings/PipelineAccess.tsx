import { Switch } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Field, SwitchField } from '../components/Field.tsx';
import { MembersPicker } from '../components/pickers.tsx';
import { TeamsPicker } from '../components/teamPickers.tsx';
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
    <section className="grid gap-4 sm:grid-cols-2">
      <Field
        label={t('private', 'Private')}
        hint={t('private-hint', 'Only its members and the departments and branches below see it.')}
      >
        <span className="flex h-9 items-center gap-2">
          <Switch
            checked={isPrivate}
            aria-label={t('private', 'Private')}
            onCheckedChange={(checked) => set({ visibility: checked ? 'private' : 'public' })}
          />
          {isPrivate && (
            <MembersPicker
              variant="outline"
              label={t('members', 'Members')}
              value={draft.memberIds ?? []}
              onChange={(memberIds) => set({ memberIds })}
            />
          )}
        </span>
      </Field>
      <Field
        label={t('departments', 'Departments')}
        hint={t('pipeline-departments-hint', 'Their supervisors see their members’ deals.')}
      >
        <TeamsPicker
          kind="department"
          variant="outline"
          className="w-full"
          value={draft.departmentIds ?? []}
          onChange={(departmentIds) => set({ departmentIds })}
        />
      </Field>
      <Field label={t('branches', 'Branches')}>
        <TeamsPicker
          kind="branch"
          variant="outline"
          className="w-full"
          value={draft.branchIds ?? []}
          onChange={(branchIds) => set({ branchIds })}
        />
      </Field>
      <span className="flex flex-col gap-3">
        <SwitchField
          label={t('only-own-deals', 'Members see only their own deals')}
          checked={draft.onlyOwnDeals ?? false}
          onChange={(onlyOwnDeals) => set({ onlyOwnDeals })}
        />
        <SwitchField
          label={t('only-team-deals', 'Members see only their departments’ deals')}
          checked={draft.onlyTeamDeals ?? false}
          onChange={(onlyTeamDeals) => set({ onlyTeamDeals })}
        />
      </span>
    </section>
  );
};
