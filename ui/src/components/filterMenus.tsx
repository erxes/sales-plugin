import { memberQueries } from '@erxes/core-contract/client';
import { EntityPicker, MemberInline, useFilterContext } from 'erxes-ui';
import { useQueryState } from 'nuqs';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { nameOf, useMemberSearch, useMembers } from '~/lib/people.ts';
import type { TeamKind } from '~/lib/types.ts';
import { pathOf, useTeams } from './teamPickers.tsx';
import { useFilterList } from './ListFilter.tsx';

export type FilterOption = { value: string; label: string; icon?: ReactNode };

/**
 * Sets a filter in the address: one value replaces it and closes the menu;
 * with `multiple`, a pick toggles and the menu stays open.
 */
const useFilterSetter = (filterKey: string, multiple?: boolean) => {
  const { resetFilterState } = useFilterContext();
  const [, setValue] = useQueryState(filterKey);

  return (ids: string[]) => {
    void setValue(ids.length ? ids.join(',') : null);

    if (!multiple) resetFilterState();
  };
};

/** A field's menu of fixed options, such as statuses or priorities. */
export const OptionsMenu = ({
  filterKey,
  options,
  multiple,
  loading,
}: {
  filterKey: string;
  options: FilterOption[];
  multiple?: boolean;
  loading?: boolean;
}) => {
  const { t } = useTranslation('sales');

  return (
    <EntityPicker
      items={options}
      itemKey={(option) => ({ id: option.value, label: option.label })}
      renderItem={(option) => (
        <>
          {option.icon}
          <span className="truncate">{option.label}</span>
        </>
      )}
      keepOrder
      multiple={multiple}
      loading={loading}
      searchPlaceholder={t('search', 'Search')}
      value={useFilterList(filterKey)}
      onValueChange={useFilterSetter(filterKey, multiple)}
    />
  );
};

/** The picked options' names, for the chip. */
export const OptionsValue = ({
  filterKey,
  options,
}: {
  filterKey: string;
  options: FilterOption[];
}) => {
  const picked = useFilterList(filterKey);

  return options
    .filter((option) => picked.includes(option.value))
    .map((option) => option.label)
    .join(', ');
};

/** Team members, searched on core. */
export const MembersMenu = ({ filterKey, multiple }: { filterKey: string; multiple?: boolean }) => {
  const { t } = useTranslation('sales');
  const [search, setSearch] = useState('');
  const found = useMemberSearch(search);

  return (
    <EntityPicker
      items={found.data?.data ?? []}
      itemKey={(member) => ({ id: member.id, label: nameOf(member) })}
      renderItem={(member) => <MemberInline memberId={member.id} members={memberQueries} />}
      multiple={multiple}
      loading={found.isFetching}
      error={found.error}
      onSearchChange={setSearch}
      searchPlaceholder={t('search', 'Search')}
      value={useFilterList(filterKey)}
      onValueChange={useFilterSetter(filterKey, multiple)}
    />
  );
};

/** The picked members' names, for the chip. */
export const MembersValue = ({ filterKey }: { filterKey: string }) => {
  const ids = useFilterList(filterKey);
  const members = useMembers(ids);

  return ids.map((id) => nameOf(members.get(id)) || '…').join(', ');
};

const useTeamOptions = (kind: TeamKind) => {
  const teams = useTeams(kind);
  const all = teams.data ?? [];

  return {
    loading: teams.isPending,
    options: all
      .map((team) => ({ value: team.id, label: pathOf(team, all) }))
      .toSorted((a, b) => a.label.localeCompare(b.label)),
  };
};

/** Departments or branches, each named with the teams above it. */
export const TeamsMenu = ({
  filterKey,
  kind,
  multiple,
}: {
  filterKey: string;
  kind: TeamKind;
  multiple?: boolean;
}) => {
  const { options, loading } = useTeamOptions(kind);

  return (
    <OptionsMenu filterKey={filterKey} options={options} multiple={multiple} loading={loading} />
  );
};

export const TeamsValue = ({ filterKey, kind }: { filterKey: string; kind: TeamKind }) => (
  <OptionsValue filterKey={filterKey} options={useTeamOptions(kind).options} />
);
