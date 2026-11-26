import { AlarmClockIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { useMultiQueryState } from '@/hooks/useQueryState';
import { ORDER_STATUS_LABELS } from '@/lib/constants';
import type { OrderStatus } from '@/lib/types';
import { Filter } from '@/modules/filter/Filter';
import { FilterSelectBar } from '@/modules/filter/FilterSelect';
import {
  DATE_FIELDS,
  FILTER_LABELS,
  SELECT_FIELDS,
  useOrdersFilterOptions,
} from './ordersFilterOptions';
import { OrdersFilterQuery } from './ordersFilterQuery';
import { OrdersFilterPopover } from './OrdersFilterPopover';

const ALL_STATUSES = Object.keys(ORDER_STATUS_LABELS).filter((status): status is OrderStatus =>
  Object.hasOwn(ORDER_STATUS_LABELS, status),
);

/**
 * The orders' filters, kept in the URL: the filter button, then each filter that is on, then
 * `children` (the count). `statuses` limits the statuses offered, as the kitchen does; a
 * `sessionKey` sends its paged list back to the first page on every change.
 */
export const OrdersFilter = ({
  id,
  statuses = ALL_STATUSES,
  sessionKey,
  children,
}: {
  id: string;
  statuses?: OrderStatus[];
  sessionKey?: string;
  children?: ReactNode;
}) => {
  const options = useOrdersFilterOptions(statuses);
  const [query] = useMultiQueryState(OrdersFilterQuery);

  return (
    <Filter id={id} sessionKey={sessionKey}>
      <Filter.Bar>
        <OrdersFilterPopover statuses={statuses} isFiltered={Object.keys(query).length > 0} />
        <Filter.SearchValueBarItem />
        {SELECT_FIELDS.map(({ key, icon: Icon }) => (
          <Filter.BarItem key={key} queryKey={key}>
            <Filter.BarName>
              <Icon />
              {FILTER_LABELS[key]}
            </Filter.BarName>
            <FilterSelectBar
              queryKey={key}
              options={options[key]}
              placeholder={`${FILTER_LABELS[key]} хайх`}
            />
          </Filter.BarItem>
        ))}
        <Filter.BarItem queryKey="isPreExclude">
          <Filter.BarName className="pr-3">
            <AlarmClockIcon />
            {FILTER_LABELS.isPreExclude}
          </Filter.BarName>
        </Filter.BarItem>
        {DATE_FIELDS.map(({ key, icon: Icon }) => (
          <Filter.BarItem key={key} queryKey={key}>
            <Filter.BarName>
              <Icon />
              {FILTER_LABELS[key]}
            </Filter.BarName>
            <Filter.Date filterKey={key} label={FILTER_LABELS[key]} />
          </Filter.BarItem>
        ))}
        {children}
      </Filter.Bar>
    </Filter>
  );
};
