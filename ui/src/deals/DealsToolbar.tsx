import { IconLayoutKanban, IconList, IconPlus } from '@tabler/icons-react';
import { Button, Toggle, ToggleGroup } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { LabelsPicker, MembersPicker, PriorityPicker } from '../components/pickers.tsx';
import { SearchInput } from '../components/SearchInput.tsx';
import { TeamsPicker } from '../components/teamPickers.tsx';
import type { Label } from '../lib/types.ts';
import type { useDealFilters } from './useDealFilters.ts';

type Filters = ReturnType<typeof useDealFilters>;

/** The deals as a board or as a list. */
const ViewSwitch = ({ state: { view, set } }: { state: Filters }) => {
  const { t } = useTranslation('sales');

  return (
    <ToggleGroup
      variant="outline"
      size="sm"
      value={[view]}
      onValueChange={([next]) => set('view', next === 'list' ? 'list' : null)}
    >
      <ToggleGroup.Item value="board" aria-label={t('board-view', 'Board')}>
        <IconLayoutKanban className="size-4" />
      </ToggleGroup.Item>
      <ToggleGroup.Item value="list" aria-label={t('list-view', 'List')}>
        <IconList className="size-4" />
      </ToggleGroup.Item>
    </ToggleGroup>
  );
};

/** Search, filters, board or list, and a new deal. */
export const DealsToolbar = ({
  state,
  labels,
  onAdd,
}: {
  state: Filters;
  labels: Label[];
  onAdd?: () => void;
}) => {
  const { t } = useTranslation('sales');
  const { filters, set } = state;

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <SearchInput
        label={t('search-deals', 'Search deals')}
        value={filters.search ?? ''}
        onChange={(value) => set('q', value)}
      />
      <Toggle
        size="sm"
        variant="outline"
        pressed={Boolean(filters.mine)}
        onPressedChange={(pressed) => set('mine', pressed)}
      >
        {t('mine', 'Mine')}
      </Toggle>
      <MembersPicker
        variant="outline"
        className="w-auto"
        empty={t('any-assignee', 'Any assignee')}
        value={filters.assignedUserIds ?? []}
        onChange={(ids) => set('assignees', ids)}
      />
      <PriorityPicker
        variant="outline"
        className="w-auto"
        empty={t('any-priority', 'Any priority')}
        value={filters.priority ?? null}
        onChange={(priority) => set('priority', priority)}
      />
      <TeamsPicker
        kind="department"
        variant="outline"
        className="w-auto"
        empty={t('any-department', 'Any department')}
        value={filters.departmentIds ?? []}
        onChange={(ids) => set('departments', ids)}
      />
      <TeamsPicker
        kind="branch"
        variant="outline"
        className="w-auto"
        empty={t('any-branch', 'Any branch')}
        value={filters.branchIds ?? []}
        onChange={(ids) => set('branches', ids)}
      />
      {labels.length > 0 && (
        <LabelsPicker
          variant="outline"
          className="w-auto"
          empty={t('any-label', 'Any label')}
          labels={labels}
          value={filters.labelIds ?? []}
          onChange={(ids) => set('labels', ids)}
        />
      )}
      <span className="ml-auto flex items-center gap-2">
        <ViewSwitch state={state} />
        {onAdd && (
          <Button size="sm" onClick={onAdd}>
            <IconPlus className="size-4" />
            {t('add-deal', 'Add deal')}
          </Button>
        )}
      </span>
    </div>
  );
};
