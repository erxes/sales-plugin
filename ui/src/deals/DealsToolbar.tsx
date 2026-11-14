import { IconLayoutKanban, IconList, IconPlus, IconSearch } from '@tabler/icons-react';
import { Button, Input, Toggle, ToggleGroup } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LabelsPicker, MembersPicker, PriorityPicker } from '../components/pickers.tsx';
import type { Label } from '../lib/types.ts';
import { useDebounced } from '../lib/useDebounced.ts';
import type { useDealFilters } from './useDealFilters.ts';

type Filters = ReturnType<typeof useDealFilters>;

const Search = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => {
  const { t } = useTranslation('sales');
  const [text, setText] = useState(value);
  const save = useDebounced(onChange, 300);

  return (
    <span className="relative">
      <IconSearch className="absolute top-2 left-2 size-4 text-muted-foreground" />
      <Input
        type="search"
        aria-label={t('search-deals', 'Search deals')}
        placeholder={t('search-deals', 'Search deals')}
        className="h-8 w-48 pl-8"
        value={text}
        onChange={(event) => {
          setText(event.target.value);
          save(event.target.value);
        }}
      />
    </span>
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
  const { filters, view, set } = state;

  return (
    <div className="flex flex-wrap items-center gap-2 border-b px-3 py-2">
      <Search value={filters.search ?? ''} onChange={(value) => set('q', value)} />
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
