import { CalendarIcon, LayersIcon, UserIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Command, CommandList, CommandSeparator } from '@/components/ui/command';
import { useConfig } from '@/hooks/useConfig';
import { useMultiQueryState } from '@/hooks/useQueryState';
import { Filter } from '@/modules/filter/Filter';
import {
  FilterSelectBar,
  FilterSelectView,
  type FilterOption,
} from '@/modules/filter/FilterSelect';
import { ORDER_LOG_SOURCES } from './orderLogUtils';
import { ORDER_LOGS_FILTER_ID, OrderLogsQuery } from './useOrderLogsVariables';
import { useUserLabel } from './useUserLabel';

const LABELS = { source: 'Эх үүсвэр', user: 'Хэрэглэгч', created: 'Огноо' };

const SOURCE_OPTIONS: FilterOption[] = Object.entries(ORDER_LOG_SOURCES).map(
  ([value, { label }]) => ({ value, label }),
);

/** The POS's till users to filter by. */
const useUserOptions = (): FilterOption[] => {
  const { config } = useConfig();
  const userLabel = useUserLabel();

  return config.users.map((user) => ({ value: user.id, label: userLabel(user.id) }));
};

const OrderLogsFilterPopover = ({ users }: { users: FilterOption[] }) => {
  const [queries] = useMultiQueryState(OrderLogsQuery);
  const hasFilters = Object.values(queries).some((value) => value !== undefined);

  return (
    <>
      <Filter.Popover>
        <Filter.Trigger isFiltered={hasFilters} />
        <Filter.Content>
          <Filter.View>
            <Command>
              <Filter.CommandInput placeholder="Шүүлтүүр" />
              <CommandList className="m-1 max-h-none">
                <Filter.SearchValueTrigger />
                <Filter.Item value="source" label={LABELS.source} active={Boolean(queries.source)}>
                  <LayersIcon />
                  {LABELS.source}
                </Filter.Item>
                <Filter.Item value="user" label={LABELS.user} active={Boolean(queries.user)}>
                  <UserIcon />
                  {LABELS.user}
                </Filter.Item>
                <CommandSeparator className="my-1" />
                <Filter.Item
                  value="created"
                  label={LABELS.created}
                  active={Boolean(queries.created)}
                >
                  <CalendarIcon />
                  {LABELS.created}
                </Filter.Item>
              </CommandList>
            </Command>
          </Filter.View>
          <FilterSelectView
            queryKey="source"
            options={SOURCE_OPTIONS}
            placeholder={`${LABELS.source} хайх`}
          />
          <FilterSelectView queryKey="user" options={users} placeholder={`${LABELS.user} хайх`} />
          <Filter.View filterKey="created">
            <Filter.DateView filterKey="created" label={LABELS.created} />
          </Filter.View>
        </Filter.Content>
      </Filter.Popover>
      <Filter.Dialog>
        <Filter.View filterKey="searchValue" inDialog>
          <Filter.DialogStringView filterKey="searchValue" label="Захиалгын дугаар" />
        </Filter.View>
        <Filter.View filterKey="created" inDialog>
          <Filter.DialogDateView filterKey="created" label={LABELS.created} />
        </Filter.View>
      </Filter.Dialog>
    </>
  );
};

/** The change logs' filters, kept in the URL, then `children` (the count). */
export const OrderLogsFilter = ({ children }: { children?: ReactNode }) => {
  const users = useUserOptions();

  return (
    <Filter id={ORDER_LOGS_FILTER_ID}>
      <Filter.Bar>
        <OrderLogsFilterPopover users={users} />
        <Filter.SearchValueBarItem />
        <Filter.BarItem queryKey="source">
          <Filter.BarName>
            <LayersIcon />
            {LABELS.source}
          </Filter.BarName>
          <FilterSelectBar
            queryKey="source"
            options={SOURCE_OPTIONS}
            placeholder={`${LABELS.source} хайх`}
          />
        </Filter.BarItem>
        <Filter.BarItem queryKey="user">
          <Filter.BarName>
            <UserIcon />
            {LABELS.user}
          </Filter.BarName>
          <FilterSelectBar queryKey="user" options={users} placeholder={`${LABELS.user} хайх`} />
        </Filter.BarItem>
        <Filter.BarItem queryKey="created">
          <Filter.BarName>
            <CalendarIcon />
            {LABELS.created}
          </Filter.BarName>
          <Filter.Date filterKey="created" label={LABELS.created} />
        </Filter.BarItem>
        {children}
      </Filter.Bar>
    </Filter>
  );
};
