import { CalendarCogIcon, CalendarIcon, ClockIcon, RefreshCwIcon, UsersIcon } from 'lucide-react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { Command, CommandList, CommandSeparator } from '@/components/ui/command';
import { useQueryState } from '@/hooks/useQueryState';
import { cn } from '@/lib/utils';
import { Filter } from '@/modules/filter/Filter';
import { FilterSelectBar, FilterSelectView } from '@/modules/filter/FilterSelect';
import { DATE_TYPE_OPTIONS, LABELS, useReportFiltered } from './reportFilter';
import { ReportTimeFilterBar, ReportTimeFilterDialogView } from './ReportTimeFilter';
import { ReportUsersFilterBar, ReportUsersFilterView } from './ReportUsersFilter';

/** Whether `key` is in the URL, to mark its filter on in the popover's list. */
const useActive = (key: string) => useQueryState(key, z.string())[0] !== null;

const ReportFilterList = () => {
  const active = {
    users: useActive('users'),
    dateType: useActive('dateType'),
    date: useActive('date'),
    time: useActive('time'),
  };

  return (
    <Command>
      <Filter.CommandInput placeholder="Шүүлтүүр" />
      <CommandList className="m-1 max-h-none">
        <Filter.Item value="users" label={LABELS.users} active={active.users}>
          <UsersIcon />
          {LABELS.users}
        </Filter.Item>
        <Filter.Item value="dateType" label={LABELS.dateType} active={active.dateType}>
          <CalendarCogIcon />
          {LABELS.dateType}
        </Filter.Item>
        <CommandSeparator className="my-1" />
        <Filter.Item value="date" label={LABELS.date} active={active.date}>
          <CalendarIcon />
          {LABELS.date}
        </Filter.Item>
        <Filter.Item value="time" label={LABELS.time} active={active.time} inDialog>
          <ClockIcon />
          {LABELS.time}
        </Filter.Item>
      </CommandList>
    </Command>
  );
};

const ReportFilterPopover = () => {
  const filtered = useReportFiltered();

  return (
    <>
      <Filter.Popover>
        <Filter.Trigger isFiltered={filtered} />
        <Filter.Content>
          <Filter.View>
            <ReportFilterList />
          </Filter.View>
          <ReportUsersFilterView />
          <FilterSelectView
            queryKey="dateType"
            options={DATE_TYPE_OPTIONS}
            placeholder={`${LABELS.dateType} хайх`}
          />
          <Filter.View filterKey="date">
            <Filter.DateView filterKey="date" label={LABELS.date} />
          </Filter.View>
        </Filter.Content>
      </Filter.Popover>
      <Filter.Dialog>
        <Filter.View filterKey="date" inDialog>
          <Filter.DialogDateView filterKey="date" label={LABELS.date} />
        </Filter.View>
        <Filter.View filterKey="time" inDialog>
          <ReportTimeFilterDialogView />
        </Filter.View>
      </Filter.Dialog>
    </>
  );
};

/**
 * The report's filters, kept in the URL: cashiers, which date, the range and its times. The
 * report loads again on each change; the button asks for it again as it stands.
 */
export const ReportFilters = ({
  loading,
  onRefresh,
}: {
  loading: boolean;
  onRefresh: () => void;
}) => (
  <div className="flex min-h-10 flex-none items-center gap-3 border-b px-3 py-1.5 print:hidden">
    <Filter id="daily-report">
      <Filter.Bar>
        <ReportFilterPopover />
        <ReportUsersFilterBar />
        <Filter.BarItem queryKey="dateType">
          <Filter.BarName>
            <CalendarCogIcon />
            {LABELS.dateType}
          </Filter.BarName>
          <FilterSelectBar
            queryKey="dateType"
            options={DATE_TYPE_OPTIONS}
            placeholder={`${LABELS.dateType} хайх`}
          />
        </Filter.BarItem>
        <Filter.BarItem queryKey="date">
          <Filter.BarName>
            <CalendarIcon />
            {LABELS.date}
          </Filter.BarName>
          <Filter.Date filterKey="date" label={LABELS.date} />
        </Filter.BarItem>
        <ReportTimeFilterBar />
      </Filter.Bar>
    </Filter>
    <Button
      type="button"
      variant="outline"
      className="h-7 flex-none gap-1.5 rounded-md px-2.5 text-xs font-medium"
      disabled={loading}
      onClick={onRefresh}
    >
      <RefreshCwIcon className={cn('size-3.5', loading && 'animate-spin')} aria-hidden="true" />
      Шинэчлэх
    </Button>
  </div>
);
