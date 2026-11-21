import {
  IconArrowsMaximize,
  IconArrowsMinimize,
  IconFilter,
  IconSearch,
} from '@tabler/icons-react';
import { Badge, Button, InputGroup, Popover } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CategoriesPicker } from '~/components/catalogPickers.tsx';
import { TeamsPicker } from '~/components/teamPickers.tsx';
import { type LineFilters, NO_FILTERS } from './useLineActions.ts';

/** The lines narrowed to product categories, branches or departments, as the old sheet's filter. */
const FilterButton = ({
  filters,
  onFilters,
}: {
  filters: LineFilters;
  onFilters: (filters: LineFilters) => void;
}) => {
  const { t } = useTranslation('sales');

  const count =
    filters.categoryIds.length + filters.branchIds.length + filters.departmentIds.length;

  return (
    <Popover>
      <Popover.Trigger render={<Button variant="ghost" size="sm" tone="muted" />}>
        <IconFilter />
        {t('filter', 'Filter')}
        {count > 0 && (
          <Badge variant="secondary" size="sm">
            {count}
          </Badge>
        )}
      </Popover.Trigger>
      <Popover.Content align="end" className="w-72">
        <div className="flex flex-col gap-2">
          <CategoriesPicker
            label={t('category', 'Category')}
            empty={t('any-category', 'Any category')}
            value={filters.categoryIds}
            onChange={(categoryIds) => onFilters({ ...filters, categoryIds })}
          />
          <TeamsPicker
            kind="branch"
            variant="outline"
            label={t('branch', 'Branch')}
            empty={t('any-branch', 'Any branch')}
            value={filters.branchIds}
            onChange={(branchIds) => onFilters({ ...filters, branchIds })}
          />
          <TeamsPicker
            kind="department"
            variant="outline"
            label={t('department', 'Department')}
            empty={t('any-department', 'Any department')}
            value={filters.departmentIds}
            onChange={(departmentIds) => onFilters({ ...filters, departmentIds })}
          />
          {count > 0 && (
            <Button variant="ghost" size="sm" onClick={() => onFilters(NO_FILTERS)}>
              {t('clear-filters', 'Clear filters')}
            </Button>
          )}
        </div>
      </Popover.Content>
    </Popover>
  );
};

/**
 * Above the lines: search by name or code, the filter, and the switch to every column. A deal's
 * lines are a few dozen rows inside its record, so they keep the design's own bar rather than a
 * list page's filter bar.
 */
export const LinesToolbar = ({
  count,
  search,
  onSearch,
  filters,
  onFilters,
  all,
  onAll,
}: {
  count: number;
  search: string;
  onSearch: (search: string) => void;
  filters: LineFilters;
  onFilters: (filters: LineFilters) => void;
  all: boolean;
  onAll: (all: boolean) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <div className="flex items-center gap-2 px-3 pt-3">
      <InputGroup className="flex-1">
        <InputGroup.Addon>
          <IconSearch />
        </InputGroup.Addon>
        <InputGroup.Input
          aria-label={t('search-lines', 'Search lines')}
          placeholder={t('search-lines-hint', 'Search lines: name, code · {{count}} lines', {
            count,
          })}
          value={search}
          onChange={(event) => onSearch(event.target.value)}
        />
      </InputGroup>
      <FilterButton filters={filters} onFilters={onFilters} />
      <Button variant="ghost" size="sm" tone="muted" aria-pressed={all} onClick={() => onAll(!all)}>
        {all ? <IconArrowsMinimize /> : <IconArrowsMaximize />}
        {all ? t('fewer-columns', 'Fewer columns') : t('all-columns', 'All columns')}
      </Button>
    </div>
  );
};
