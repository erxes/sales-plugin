import { FilterDialogDateView } from './date-filter/DialogDateView';
import {
  FilterBar,
  FilterBarButton,
  FilterBarItem,
  FilterBarName,
  FilterSearchValueBarItem,
} from './FilterBar';
import {
  FilterCommandInput,
  FilterCommandItem,
  FilterContent,
  FilterDialog,
  FilterItem,
  FilterPopover,
  FilterSearchValueTrigger,
  FilterTrigger,
  FilterView,
} from './FilterPopover';
import { FilterProvider } from './FilterProvider';
import { FilterBarDate, FilterDateView, FilterDialogStringView } from './FilterValueViews';

/**
 * A list's filters, kept in the URL: `<Filter id sessionKey>` around a `Filter.Bar` that holds the
 * `Filter.Popover` (pick a filter), the `Filter.Dialog` (search text, date ranges) and a
 * `Filter.BarItem` for each filter that is on.
 */
export const Filter = Object.assign(FilterProvider, {
  Trigger: FilterTrigger,
  Popover: FilterPopover,
  Content: FilterContent,
  Item: FilterItem,
  CommandItem: FilterCommandItem,
  CommandInput: FilterCommandInput,
  View: FilterView,
  SearchValueTrigger: FilterSearchValueTrigger,
  SearchValueBarItem: FilterSearchValueBarItem,
  Dialog: FilterDialog,
  DialogStringView: FilterDialogStringView,
  DialogDateView: FilterDialogDateView,
  DateView: FilterDateView,
  Bar: FilterBar,
  BarItem: FilterBarItem,
  BarName: FilterBarName,
  BarButton: FilterBarButton,
  Date: FilterBarDate,
});
