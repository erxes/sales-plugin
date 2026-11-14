import { useMutation } from '@tanstack/react-query';
import { PageContainer, PageHeader, Tabs } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useSearchParams } from 'react-router-dom';
import { SettingsList, SettingsRow } from '../../components/SettingsList.tsx';
import { pathOf, useTeams } from '../../components/teamPickers.tsx';
import { useMe } from '../../lib/me.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import { nameOf, useMembers } from '../../lib/people.ts';
import type { Team, TeamKind } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { TeamDialog } from './TeamDialog.tsx';

/** One kind's teams, each named with the teams above it, so the tree reads top down. */
const Teams = ({ kind }: { kind: TeamKind }) => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('team.manage');
  const teams = useTeams(kind);
  const all = teams.data ?? [];
  const supervisors = useMembers(all.map((team) => team.supervisorId));
  const [editing, setEditing] = useState<{ team?: Team } | null>(null);

  const remove = useMutation(
    orpc.teams.remove.mutationOptions(useMutationHandlers([orpc.teams.key()])),
  );

  const rows = all
    .map((team) => ({ team, path: pathOf(team, all) }))
    .toSorted((a, b) => a.path.localeCompare(b.path));

  const detailOf = (team: Team) =>
    [
      team.code,
      t('member-count', '{{count}} members', { count: team.memberIds.length }),
      team.supervisorId &&
        t('led-by', 'Supervisor: {{name}}', {
          name: nameOf(supervisors.get(team.supervisorId)) || team.supervisorId,
        }),
    ]
      .filter(Boolean)
      .join(' · ');

  const isDepartment = kind === 'department';

  return (
    <>
      <SettingsList
        canChange={canChange}
        hint={
          isDepartment
            ? t('departments-hint', 'Pipelines, stages and deals can be kept to departments.')
            : t('branches-hint', 'Pipelines, deals and points of sale can belong to branches.')
        }
        addLabel={
          isDepartment ? t('add-department', 'Add department') : t('add-branch', 'Add branch')
        }
        onAdd={() => setEditing({})}
        loading={teams.isPending}
        error={teams.error}
        retry={() => void teams.refetch()}
        empty={
          all.length || teams.isPending
            ? null
            : isDepartment
              ? t('no-departments', 'No departments yet.')
              : t('no-branches', 'No branches yet.')
        }
      >
        {rows.map(({ team, path }) => (
          <SettingsRow
            key={team.id}
            canChange={canChange}
            title={path}
            detail={detailOf(team)}
            onEdit={() => setEditing({ team })}
            onRemove={() => remove.mutate({ id: team.id })}
          />
        ))}
      </SettingsList>
      {editing && <TeamDialog kind={kind} team={editing.team} onClose={() => setEditing(null)} />}
    </>
  );
};

/** `/sales/settings/teams?tab=`: the departments and branches sales keeps. */
export const TeamsPage = () => {
  const { t } = useTranslation('sales');
  const [params, setParams] = useSearchParams();
  const tab: TeamKind = params.get('tab') === 'branch' ? 'branch' : 'department';

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start>
          <h1 className="text-sm font-semibold">
            {t('departments-branches', 'Departments and branches')}
          </h1>
        </PageHeader.Start>
      </PageHeader>
      <Tabs
        value={tab}
        onValueChange={(next: TeamKind) => setParams({ tab: next }, { replace: true })}
        className="flex min-h-0 flex-1 flex-col"
      >
        <span className="px-6">
          <Tabs.List variant="underline">
            <Tabs.Trigger value="department">{t('departments', 'Departments')}</Tabs.Trigger>
            <Tabs.Trigger value="branch">{t('branches', 'Branches')}</Tabs.Trigger>
          </Tabs.List>
        </span>
        <div className="styled-scroll min-h-0 flex-1 overflow-y-auto p-6">
          <Tabs.Content value="department">
            <Teams kind="department" />
          </Tabs.Content>
          <Tabs.Content value="branch">
            <Teams kind="branch" />
          </Tabs.Content>
        </div>
      </Tabs>
    </PageContainer>
  );
};
