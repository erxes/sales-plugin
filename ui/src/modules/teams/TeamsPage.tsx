import { useMutation } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { SettingsHeader, SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { pathOf, useTeams } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { Team, TeamKind } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

/** How the pages of departments or branches word them. */
export const useTeamWords = (kind: TeamKind) => {
  const { t } = useTranslation('sales');

  return kind === 'department'
    ? {
        title: t('departments', 'Departments'),
        add: t('add-department', 'Add department'),
        new: t('new-department', 'New department'),
        count: (count: number) => t('department-count', '{{count}} departments', { count }),
        empty: t('no-departments', 'No departments yet'),
        hint: t('departments-hint', 'Pipelines, stages and deals can be kept to departments.'),
      }
    : {
        title: t('branches', 'Branches'),
        add: t('add-branch', 'Add branch'),
        new: t('new-branch', 'New branch'),
        count: (count: number) => t('branch-count', '{{count}} branches', { count }),
        empty: t('no-branches', 'No branches yet'),
        hint: t('branches-hint', 'Pipelines, deals and points of sale can belong to branches.'),
      };
};

/**
 * `/sales/settings/teams/:kind`: the departments or the branches sales keeps,
 * each named with the teams above it, so the tree reads top down.
 */
export const TeamsPage = () => {
  const { t } = useTranslation('sales');
  const kind: TeamKind = useParams().kind === 'branch' ? 'branch' : 'department';
  const words = useTeamWords(kind);
  const canChange = useMe().can('team.manage');
  const teams = useTeams(kind);
  const all = teams.data ?? [];
  const supervisors = useMembers(all.map((team) => team.supervisorId));
  const navigate = useNavigate();
  const open = (id: string) => void navigate(paths.settingsTeam(kind, id));

  const remove = useMutation(
    orpc.teams.remove.mutationOptions(useMutationHandlers([orpc.teams.key()])),
  );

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

  const rows = all
    .map((team) => ({ id: team.id, title: pathOf(team, all), detail: detailOf(team) }))
    .toSorted((a, b) => a.title.localeCompare(b.title));

  const add = canChange ? () => open('new') : undefined;

  return (
    <PageContainer>
      <SettingsHeader
        title={words.title}
        icon={kind === 'department' ? FIELD_ICONS.department : FIELD_ICONS.branch}
        addLabel={words.add}
        onAdd={add}
      />
      <SettingsTable
        tableId={`sales_teams_${kind}`}
        rows={rows}
        count={words.count(rows.length)}
        canChange={canChange}
        nameLabel={t('name', 'Name')}
        detailLabel={t('details', 'Details')}
        onOpen={open}
        onRemove={(id) => remove.mutate({ id })}
        loading={teams.isPending}
        error={teams.error}
        retry={() => void teams.refetch()}
        empty={
          <EmptyState
            icon={<FIELD_ICONS.department />}
            title={words.empty}
            description={words.hint}
            action={
              add && (
                <Button onClick={add}>
                  <IconPlus />
                  {words.add}
                </Button>
              )
            }
          />
        }
      />
    </PageContainer>
  );
};
