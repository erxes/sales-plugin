import { useMutation } from '@tanstack/react-query';
import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormRow, FormSheet } from '~/components/FormSheet.tsx';
import { MemberSelect, MembersPicker } from '~/components/pickers.tsx';
import { TeamSelect } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { Team, TeamInput, TeamKind } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';

const useTitle = (kind: TeamKind, team?: Team) => {
  const { t } = useTranslation('sales');

  if (team) return team.name;

  return kind === 'department'
    ? t('new-department', 'New department')
    : t('new-branch', 'New branch');
};

/** A team's name, code, parent, supervisor and members, one row each. */
const TeamFields = ({
  draft,
  onChange,
}: {
  draft: TeamInput;
  onChange: (patch: Partial<TeamInput>) => void;
}) => {
  const { t } = useTranslation('sales');
  const picker = { variant: 'outline' as const, className: 'w-full' };

  return (
    <>
      <FormRow id="team-name" label={t('name', 'Name')} icon={FIELD_ICONS.name} required>
        <Input
          id="team-name"
          required
          value={draft.name}
          onChange={(event) => onChange({ name: event.target.value })}
        />
      </FormRow>
      <FormRow id="team-code" label={t('code', 'Code')} icon={FIELD_ICONS.number}>
        <Input
          id="team-code"
          value={draft.code ?? ''}
          onChange={(event) => onChange({ code: event.target.value || null })}
        />
      </FormRow>
      <FormRow
        label={t('parent-team', 'Under')}
        icon={draft.kind === 'department' ? FIELD_ICONS.department : FIELD_ICONS.branch}
      >
        <TeamSelect
          {...picker}
          kind={draft.kind}
          label={t('parent-team', 'Under')}
          empty={t('top-level', 'Top level')}
          value={draft.parentId}
          onChange={(parentId) => onChange({ parentId })}
        />
      </FormRow>
      <FormRow
        label={t('supervisor', 'Supervisor')}
        icon={FIELD_ICONS.supervisor}
        hint={t('supervisor-hint', 'Sees the deals of this team and the teams under it.')}
      >
        <MemberSelect
          {...picker}
          label={t('supervisor', 'Supervisor')}
          value={draft.supervisorId ?? null}
          onChange={(supervisorId) => onChange({ supervisorId })}
        />
      </FormRow>
      <FormRow label={t('members', 'Members')} icon={FIELD_ICONS.members}>
        <MembersPicker
          {...picker}
          label={t('members', 'Members')}
          value={draft.memberIds ?? []}
          onChange={(memberIds) => onChange({ memberIds })}
        />
      </FormRow>
    </>
  );
};

/** Adds or changes a department or branch in the side panel (`?team=new|<id>`). */
export const TeamSheet = ({
  kind,
  team,
  onClose,
}: {
  kind: TeamKind;
  team?: Team;
  onClose: () => void;
}) => {
  const [draft, setDraft] = useState<TeamInput>(() => ({
    kind,
    name: team?.name ?? '',
    code: team?.code ?? null,
    parentId: team?.parentId ?? null,
    supervisorId: team?.supervisorId ?? null,
    memberIds: team?.memberIds ?? [],
  }));

  const save = useMutation({
    ...useMutationHandlers([orpc.teams.key()], onClose),
    mutationFn: (input: TeamInput) =>
      team
        ? client.teams.update({
            id: team.id,
            name: input.name,
            code: input.code,
            parentId: input.parentId,
            supervisorId: input.supervisorId,
            memberIds: input.memberIds,
          })
        : client.teams.create(input),
  });

  return (
    <FormSheet
      title={useTitle(kind, team)}
      saving={save.isPending}
      canSave={draft.name.trim().length > 0}
      onSave={() => save.mutate(draft)}
      onClose={onClose}
    >
      <TeamFields
        draft={draft}
        onChange={(patch) => setDraft((current) => ({ ...current, ...patch }))}
      />
    </FormSheet>
  );
};
