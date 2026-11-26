import { useState, type ComponentProps } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { DialogContent, DialogFooter, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { DateFilterCommand } from './date-filter/DateFilterCommand';
import { getDisplayValue } from './date-filter/getDisplayValue';
import { FilterBarButton } from './FilterBar';
import {
  filterDialogButtonClass,
  filterDialogClass,
  filterDialogOverlayClass,
} from './filterClassNames';
import { FilterContent } from './FilterPopover';
import { useFilterContext } from './FilterProvider';
import { useFilterQueryState } from './useFilterQueryState';

/** The dialog for a text filter; `searchValue` is the list's search. */
export const FilterDialogStringView = ({
  filterKey,
  label,
}: {
  filterKey: string;
  label?: string;
}) => {
  const { resetFilterState } = useFilterContext();
  const [query, setQuery] = useFilterQueryState(filterKey, z.string());
  const [text, setText] = useState(query ?? '');
  const isSearch = !label && filterKey === 'searchValue';
  const placeholder = isSearch ? 'Хайх утгаа оруулна уу' : (label ?? filterKey);

  return (
    <DialogContent
      hideClose
      overlayClassName={filterDialogOverlayClass}
      className={filterDialogClass}
    >
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setQuery(text.trim() || null);
          resetFilterState();
        }}
      >
        <DialogHeader>
          <DialogTitle className="text-lg font-medium">
            {isSearch ? 'Хайх' : `${label ?? filterKey}-аар шүүх`}
          </DialogTitle>
        </DialogHeader>
        <Input
          autoFocus
          placeholder={placeholder}
          aria-label={placeholder}
          className="my-4 h-7 rounded-sm border-0 px-3 text-[13px] shadow-xs placeholder:text-zinc-400"
          value={text}
          onChange={(event) => setText(event.target.value)}
        />
        <DialogFooter className="sm:space-x-3">
          <Button
            type="button"
            variant="outline"
            className={filterDialogButtonClass}
            onClick={resetFilterState}
          >
            Болих
          </Button>
          <Button type="submit" className={filterDialogButtonClass}>
            Хэрэглэх
          </Button>
        </DialogFooter>
      </form>
    </DialogContent>
  );
};

/** A date filter's view in the popover: the fixed ranges, and the dialog for others. */
export const FilterDateView = ({ filterKey, label }: { filterKey: string; label?: string }) => {
  const { resetFilterState } = useFilterContext();
  const [query, setQuery] = useFilterQueryState(filterKey, z.string());

  return (
    <DateFilterCommand
      focusOnMount
      filterKey={filterKey}
      label={label}
      selected={query ?? ''}
      onSelect={(value) => {
        setQuery(value);
        resetFilterState();
      }}
    />
  );
};

/** A date filter's value in the bar; a click picks another range. */
export const FilterBarDate = ({
  filterKey,
  label,
  ...props
}: ComponentProps<typeof FilterBarButton> & { filterKey: string; label?: string }) => {
  const [query, setQuery] = useFilterQueryState(filterKey, z.string());
  const [open, setOpen] = useState(false);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterBarButton {...props}>{getDisplayValue(query ?? '')}</FilterBarButton>
      </PopoverTrigger>
      <FilterContent>
        <DateFilterCommand
          filterKey={filterKey}
          label={label}
          selected={query ?? ''}
          onSelect={(value) => {
            setQuery(value);
            setOpen(false);
          }}
        />
      </FilterContent>
    </Popover>
  );
};
