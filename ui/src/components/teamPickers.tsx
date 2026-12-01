import { useQuery } from '@tanstack/react-query';
import { useTranslation } from 'react-i18next';
import type { Team, TeamKind } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { MultiPicker, Picker } from './Picker.tsx';

type Common = {
  kind: TeamKind;
  label?: string;
  /** What shows with nothing picked. */
  empty?: string;
  variant?: 'field' | 'relation' | 'ghost' | 'outline';
  disabled?: boolean;
  className?: string;
};

/** Every department or branch; changes rarely, so it stays cached a while. */
const useTeams = (kind?: TeamKind) =>
  useQuery({ ...orpc.teams.list.queryOptions({ input: { kind } }), staleTime: 60_000 });

/** A team's name with the teams above it: `Sales › Retail`. */
const pathOf = (team: Team, all: Team[]) => {
  const byId = new Map(all.map((each) => [each.id, each]));
  const names = [team.name];
  let parent = team.parentId ? byId.get(team.parentId) : undefined;

  while (parent && names.length < 10) {
    names.unshift(parent.name);
    parent = parent.parentId ? byId.get(parent.parentId) : undefined;
  }

  return names.join(' › ');
};

const useLabels = (kind: TeamKind) => {
  const { t } = useTranslation('sales');
  const teams = useTeams(kind);
  const all = teams.data ?? [];

  return {
    loading: teams.isPending,
    options: all
      .map((team) => ({ value: team.id, label: pathOf(team, all) }))
      .toSorted((a, b) => a.label.localeCompare(b.label)),
    name: kind === 'department' ? t('departments', 'Departments') : t('branches', 'Branches'),
    one: kind === 'department' ? t('department', 'Department') : t('branch', 'Branch'),
    none: kind === 'department' ? t('no-department', 'No department') : t('no-branch', 'No branch'),
  };
};

/** Several departments or branches. */
export const TeamsPicker = ({
  kind,
  label,
  empty,
  value,
  onChange,
  ...rest
}: Common & { value: string[]; onChange: (ids: string[]) => void }) => {
  const { options, loading, name, none } = useLabels(kind);

  return (
    <MultiPicker
      {...rest}
      label={label ?? name}
      placeholder={empty ?? none}
      loading={loading}
      options={options}
      values={value}
      onChange={onChange}
    />
  );
};

/** One department or branch, or none. */
export const TeamSelect = ({
  kind,
  label,
  empty,
  value,
  onChange,
  ...rest
}: Common & { value: string | null | undefined; onChange: (id: string | null) => void }) => {
  const { options, loading, one, none } = useLabels(kind);

  return (
    <Picker
      {...rest}
      label={label ?? one}
      none={empty ?? none}
      loading={loading}
      options={options}
      value={value}
      onChange={onChange}
    />
  );
};

/** The departments or branches as a filter field's options, named with the teams above them. */
export const useTeamOptions = (kind: TeamKind) => {
  const all = useTeams(kind).data ?? [];

  return all.map((team) => ({ value: team.id, label: pathOf(team, all) }));
};

/** A line's place as one name, `Warehouse · Bakery`: its branch, then its department; empty for none. */
export const usePlaceName = () => {
  const branches = useTeamOptions('branch');
  const departments = useTeamOptions('department');

  return ({ branchId, departmentId }: { branchId: string | null; departmentId: string | null }) =>
    [
      branches.find((team) => team.value === branchId)?.label,
      departments.find((team) => team.value === departmentId)?.label,
    ]
      .filter(Boolean)
      .join(' · ');
};
