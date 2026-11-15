import { useMutation } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { IconPlus } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import { useParams } from 'react-router-dom';
import { SettingsHeader, SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { pathOf, useTeams } from '~/components/teamPickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { usePanel } from '~/lib/panel.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { Team, TeamKind } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { TeamSheet } from './TeamSheet.tsx';

const useWords = (kind: TeamKind) => {
  const { t } = useTranslation('sales');

  return kind === 'department'
    ? {
        title: t('departments', 'Departments'),
        add: t('add-department', 'Add department'),
        count: (count: number) => t('department-count', '{{count}} departments', { count }),
        empty: t('no-departments', 'No departments yet'),
        hint: t('departments-hint', 'Pipelines, stages and deals can be kept to departments.'),
      }
    : {
        title: t('branches', 'Branches'),
        add: t('add-branch', 'Add branch'),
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
  const words = useWords(kind);
  const canChange = useMe().can('team.manage');
  const teams = useTeams(kind);
  const all = teams.data ?? [];
  const supervisors = useMembers(all.map((team) => team.supervisorId));
  const panel = usePanel('team');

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

  const add = canChange ? () => panel.open('new') : undefined;
  const editing = all.find((team) => team.id === panel.openId);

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
        onOpen={panel.open}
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
      {canChange && (panel.isNew || editing) && (
        <TeamSheet key={panel.openId} kind={kind} team={editing} onClose={panel.close} />
      )}
    </PageContainer>
  );
};
