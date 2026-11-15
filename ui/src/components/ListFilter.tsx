import { type Icon, IconFilter2, IconSearch } from '@tabler/icons-react';
import { Button, Combobox, Command, Filter, Popover, useFilterContext } from 'erxes-ui';
import { parseAsString, useQueryState, useQueryStates } from 'nuqs';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/** A field the list can be narrowed by: its address key, name, icon, menu and chip value. */
export type ListFilterField = {
  key: string;
  label: string;
  icon: Icon;
  /** The field's menu; a field without one is a yes/no that applies when picked. */
  menu?: ReactNode;
  /** What the applied filter's chip shows. */
  value?: ReactNode;
};

/** A filter's value in the address, or null. */
export const useFilterValue = (key: string) => useQueryState(key)[0];

/** A filter's values in the address (`?labels=a,b`). */
export const useFilterList = (key: string) => {
  const value = useFilterValue(key);

  return value ? value.split(',').filter(Boolean) : [];
};

/** An applied field as a chip: its name, its value (which reopens its menu), ✕ to clear. */
const FieldChip = ({ field }: { field: ListFilterField }) => {
  const { setOpen, setView } = useFilterContext();
  const FieldIcon = field.icon;

  return (
    <Filter.BarItem queryKey={field.key}>
      <Filter.BarName>
        <FieldIcon />
        {field.label}
      </Filter.BarName>
      {field.menu && (
        <Filter.BarButton
          onClick={() => {
            setView(field.key);
            setOpen(true);
          }}
        >
          {field.value}
        </Filter.BarButton>
      )}
    </Filter.BarItem>
  );
};

/** A yes/no field in the menu: picking it applies it. */
const FlagItem = ({ field }: { field: ListFilterField }) => {
  const [, setFlag] = useQueryState(field.key);
  const FieldIcon = field.icon;

  return (
    <Filter.CommandItem
      value={field.key}
      keywords={[field.label]}
      onSelect={() => void setFlag('1')}
    >
      <FieldIcon />
      {field.label}
    </Filter.CommandItem>
  );
};

const SearchChip = () => {
  const { t } = useTranslation('sales');
  const search = useFilterValue('searchValue');

  return (
    <Filter.BarItem queryKey="searchValue">
      <Filter.BarName>
        <IconSearch />
        {t('search', 'Search')}
      </Filter.BarName>
      <Filter.BarButton filterKey="searchValue" inDialog>
        {search}
      </Filter.BarButton>
    </Filter.BarItem>
  );
};

/** The filter button's menu: search, then every field; each field opens its own view. */
const FilterMenu = ({ fields, search }: { fields: ListFilterField[]; search: boolean }) => {
  const { t } = useTranslation('sales');

  return (
    <Combobox.Content align="start" className="w-72">
      <Filter.View>
        <Command>
          <Filter.CommandInput placeholder={t('filter-by', 'Filter by…')} focusOnMount />
          <Command.List>
            <Command.Empty>{t('no-matches', 'No matches')}</Command.Empty>
            {search && (
              <Filter.Item value="searchValue" keywords={[t('search', 'Search')]} inDialog>
                <IconSearch />
                {t('search', 'Search')}
              </Filter.Item>
            )}
            {fields.map((field) => {
              if (!field.menu) return <FlagItem key={field.key} field={field} />;

              const FieldIcon = field.icon;

              return (
                <Filter.Item key={field.key} value={field.key} keywords={[field.label]}>
                  <FieldIcon />
                  {field.label}
                </Filter.Item>
              );
            })}
          </Command.List>
        </Command>
      </Filter.View>
      {fields.map(
        (field) =>
          field.menu && (
            <Filter.View key={field.key} filterKey={field.key}>
              {field.menu}
            </Filter.View>
          ),
      )}
    </Combobox.Content>
  );
};

/**
 * The list's one bar, as core's lists have it: applied filters as chips and
 * the filter button, whose menu offers search first and then every field;
 * the record count and the view toggle sit at its right end. Every value
 * lives in the address (nuqs), search as `searchValue`.
 */
export const ListFilter = ({
  id,
  fields,
  search = true,
  total,
  end,
}: {
  /** Unique per list: the menu's open state and hotkey scope. */
  id: string;
  fields: ListFilterField[];
  /** Offers a text search (`searchValue`). */
  search?: boolean;
  /** The record count, as the list words it. */
  total?: string;
  /** The view toggle. */
  end?: ReactNode;
}) => {
  const { t } = useTranslation('sales');
  const keys = [...(search ? ['searchValue'] : []), ...fields.map((field) => field.key)];
  const [values] = useQueryStates(Object.fromEntries(keys.map((key) => [key, parseAsString])));
  const applied = Object.values(values).filter(Boolean).length;

  return (
    <div className="flex min-h-10 shrink-0 items-center gap-2 border-b px-3">
      <Filter id={id}>
        <Filter.Bar className="min-w-0 flex-nowrap">
          <div className="flex min-w-0 items-center gap-1 overflow-x-auto py-1">
            {search && <SearchChip />}
            {fields.map((field) => (
              <FieldChip key={field.key} field={field} />
            ))}
          </div>
          <Filter.Popover scope={id}>
            <Popover.Trigger
              render={
                <Button
                  size="sm"
                  aria-label={t('filter', 'Filter')}
                  variant={applied ? 'secondary' : 'ghost'}
                  className="h-7 min-w-7"
                />
              }
            >
              <IconFilter2 className="size-4" />
              {applied > 0 && <span className="text-xs tabular-nums">{applied}</span>}
            </Popover.Trigger>
            <FilterMenu fields={fields} search={search} />
          </Filter.Popover>
          {search && (
            <Filter.Dialog>
              <Filter.View filterKey="searchValue" inDialog>
                <Filter.DialogStringView filterKey="searchValue" />
              </Filter.View>
            </Filter.Dialog>
          )}
        </Filter.Bar>
      </Filter>
      {total && (
        <span className="ml-auto shrink-0 text-sm font-medium text-muted-foreground tabular-nums">
          {total}
        </span>
      )}
      {end && <span className={total ? 'shrink-0' : 'ml-auto shrink-0'}>{end}</span>}
    </div>
  );
};
