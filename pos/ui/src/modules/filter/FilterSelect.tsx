import { Command as CommandPrimitive } from 'cmdk';
import { CheckIcon } from 'lucide-react';
import { useState } from 'react';
import { z } from 'zod';
import { Command, CommandEmpty, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { cn } from '@/lib/utils';
import { FilterBarButton } from './FilterBar';
import { filterActiveClass, filterInputClass, filterItemClass } from './filterClassNames';
import { FilterContent, FilterView } from './FilterPopover';
import { useFilterContext } from './FilterProvider';
import { useFilterQueryState } from './useFilterQueryState';

export type FilterOption = { value: string; label: string };

type FilterSelectProps = {
  queryKey: string;
  options: FilterOption[];
  placeholder: string;
};

/** The picked option; picking it again clears the filter. */
const useFilterSelectValue = (queryKey: string) => {
  const [selected, setSelected] = useFilterQueryState(queryKey, z.string());

  const select = (value: string) => setSelected(selected === value ? null : value);

  return { selected, select };
};

const OptionList = ({
  options,
  placeholder,
  selected,
  onSelect,
}: Omit<FilterSelectProps, 'queryKey'> & {
  selected: string | null;
  onSelect: (value: string) => void;
}) => (
  <Command>
    <div className="border-b bg-background">
      <CommandPrimitive.Input autoFocus placeholder={placeholder} className={filterInputClass} />
    </div>
    <CommandList className="m-1 max-h-72">
      <CommandEmpty className="py-8 text-center text-[13px] text-muted-foreground">
        Олдсонгүй
      </CommandEmpty>
      {options.map((option) => {
        const checked = selected === option.value;

        return (
          <CommandItem
            key={option.value}
            value={`${option.label} ${option.value}`}
            className={cn(filterItemClass, checked && filterActiveClass)}
            onSelect={() => onSelect(option.value)}
          >
            <span className="truncate">{option.label}</span>
            {checked && <CheckIcon className="ml-auto text-primary" />}
          </CommandItem>
        );
      })}
    </CommandList>
  </Command>
);

/** A one-of-many filter's view in the popover. */
export const FilterSelectView = ({ queryKey, options, placeholder }: FilterSelectProps) => {
  const { resetFilterState } = useFilterContext();
  const { selected, select } = useFilterSelectValue(queryKey);

  return (
    <FilterView filterKey={queryKey}>
      <OptionList
        options={options}
        placeholder={placeholder}
        selected={selected}
        onSelect={(value) => {
          select(value);
          resetFilterState();
        }}
      />
    </FilterView>
  );
};

/** A one-of-many filter's value in the bar; a click picks another. */
export const FilterSelectBar = ({ queryKey, options, placeholder }: FilterSelectProps) => {
  const [open, setOpen] = useState(false);
  const { selected, select } = useFilterSelectValue(queryKey);
  const label = options.find((option) => option.value === selected)?.label ?? selected;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <FilterBarButton>
          <span className="truncate">{label}</span>
        </FilterBarButton>
      </PopoverTrigger>
      <FilterContent>
        <OptionList
          options={options}
          placeholder={placeholder}
          selected={selected}
          onSelect={(value) => {
            select(value);
            setOpen(false);
          }}
        />
      </FilterContent>
    </Popover>
  );
};
