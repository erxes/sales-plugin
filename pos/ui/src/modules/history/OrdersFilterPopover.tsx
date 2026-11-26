import { AlarmClockIcon, CheckIcon } from 'lucide-react';
import { Command, CommandList, CommandSeparator } from '@/components/ui/command';
import { useMultiQueryState } from '@/hooks/useQueryState';
import type { OrderStatus } from '@/lib/types';
import { Filter } from '@/modules/filter/Filter';
import { filterActiveClass } from '@/modules/filter/filterClassNames';
import { FilterSelectView } from '@/modules/filter/FilterSelect';
import {
  DATE_FIELDS,
  FILTER_LABELS,
  SELECT_FIELDS,
  useOrdersFilterOptions,
} from './ordersFilterOptions';
import { OrdersFilterQuery } from './ordersFilterQuery';

/** The popover's first view: search, each filter, the pre-order switch and the date ranges. */
const OrdersFilterMenu = () => {
  const [query, setQuery] = useMultiQueryState(OrdersFilterQuery);
  const isPreExclude = query.isPreExclude === true;

  return (
    <Filter.View>
      <Command>
        <Filter.CommandInput placeholder="Шүүлтүүр" />
        <CommandList className="m-1 max-h-none">
          <Filter.SearchValueTrigger />
          {SELECT_FIELDS.map(({ key, icon: Icon }) => (
            <Filter.Item
              key={key}
              value={key}
              label={FILTER_LABELS[key]}
              active={query[key] !== undefined}
            >
              <Icon />
              {FILTER_LABELS[key]}
            </Filter.Item>
          ))}
          <Filter.CommandItem
            value={FILTER_LABELS.isPreExclude}
            className={isPreExclude ? filterActiveClass : undefined}
            onSelect={() => setQuery({ isPreExclude: isPreExclude ? null : true })}
          >
            <AlarmClockIcon />
            {FILTER_LABELS.isPreExclude}
            {isPreExclude && <CheckIcon className="ml-auto text-primary" />}
          </Filter.CommandItem>
          <CommandSeparator className="my-1" />
          {DATE_FIELDS.map(({ key, icon: Icon }) => (
            <Filter.Item
              key={key}
              value={key}
              label={FILTER_LABELS[key]}
              active={query[key] !== undefined}
            >
              <Icon />
              {FILTER_LABELS[key]}
            </Filter.Item>
          ))}
        </CommandList>
      </Command>
    </Filter.View>
  );
};

/** The filter button's popover, and the dialog for the search text and the date ranges. */
export const OrdersFilterPopover = ({
  statuses,
  isFiltered,
}: {
  statuses: OrderStatus[];
  isFiltered: boolean;
}) => {
  const options = useOrdersFilterOptions(statuses);

  return (
    <>
      <Filter.Popover>
        <Filter.Trigger isFiltered={isFiltered} />
        <Filter.Content>
          <OrdersFilterMenu />
          {SELECT_FIELDS.map(({ key }) => (
            <FilterSelectView
              key={key}
              queryKey={key}
              options={options[key]}
              placeholder={`${FILTER_LABELS[key]} хайх`}
            />
          ))}
          {DATE_FIELDS.map(({ key }) => (
            <Filter.View key={key} filterKey={key}>
              <Filter.DateView filterKey={key} label={FILTER_LABELS[key]} />
            </Filter.View>
          ))}
        </Filter.Content>
      </Filter.Popover>
      <Filter.Dialog>
        <Filter.View filterKey="searchValue" inDialog>
          <Filter.DialogStringView filterKey="searchValue" />
        </Filter.View>
        {DATE_FIELDS.map(({ key }) => (
          <Filter.View key={key} filterKey={key} inDialog>
            <Filter.DialogDateView filterKey={key} label={FILTER_LABELS[key]} />
          </Filter.View>
        ))}
      </Filter.Dialog>
    </>
  );
};
