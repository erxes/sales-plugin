import { CalendarIcon, CircleDotIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Command, CommandList } from '@/components/ui/command';
import { useMultiQueryState } from '@/hooks/useQueryState';
import { Filter } from '@/modules/filter/Filter';
import { FilterSelectBar, FilterSelectView } from '@/modules/filter/FilterSelect';
import { COVER_STATUS_OPTIONS } from './CoverStatus';
import { COVERS_FILTER_ID, CoverFilters } from './useCoverList';

const LABELS = { created: 'Огнооны хүрээ', status: 'Төлөв' };

const CoversFilterPopover = () => {
  const [queries] = useMultiQueryState(CoverFilters);

  return (
    <>
      <Filter.Popover>
        <Filter.Trigger isFiltered={Boolean(queries.created ?? queries.status)} />
        <Filter.Content>
          <Filter.View>
            <Command>
              <Filter.CommandInput placeholder="Шүүлтүүр" />
              <CommandList className="m-1 max-h-none">
                <Filter.Item value="status" label={LABELS.status} active={Boolean(queries.status)}>
                  <CircleDotIcon />
                  {LABELS.status}
                </Filter.Item>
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
            queryKey="status"
            options={COVER_STATUS_OPTIONS}
            placeholder={`${LABELS.status} хайх`}
          />
          <Filter.View filterKey="created">
            <Filter.DateView filterKey="created" label={LABELS.created} />
          </Filter.View>
        </Filter.Content>
      </Filter.Popover>
      <Filter.Dialog>
        <Filter.View filterKey="created" inDialog>
          <Filter.DialogDateView filterKey="created" label={LABELS.created} />
        </Filter.View>
      </Filter.Dialog>
    </>
  );
};

/**
 * The list's filters, kept in the URL: the days the cash-ups ended in, and their status.
 * `children` sit at the bar's end.
 */
export const CoversFilter = ({ children }: { children?: ReactNode }) => (
  <Filter id={COVERS_FILTER_ID}>
    <Filter.Bar>
      <CoversFilterPopover />
      <Filter.BarItem queryKey="status">
        <Filter.BarName>
          <CircleDotIcon />
          {LABELS.status}
        </Filter.BarName>
        <FilterSelectBar
          queryKey="status"
          options={COVER_STATUS_OPTIONS}
          placeholder={`${LABELS.status} хайх`}
        />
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
