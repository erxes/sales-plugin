import { Command as CommandPrimitive } from 'cmdk';
import { CheckIcon } from 'lucide-react';
import { Command, CommandItem, CommandList } from '@/components/ui/command';
import { cn } from '@/lib/utils';
import { filterActiveClass, filterInputClass, filterItemClass } from '../filterClassNames';
import { useFilterContext } from '../FilterProvider';
import { FIXED_DATES } from './dateTokens';
import { getDisplayValue } from './getDisplayValue';

/** The fixed ranges to pick from, and a way into the dialog for any other range. */
export const DateFilterCommand = ({
  filterKey,
  selected,
  onSelect,
  focusOnMount,
  label = 'Огноо',
}: {
  filterKey: string;
  selected: string;
  onSelect: (value: string) => void;
  focusOnMount?: boolean;
  label?: string;
}) => {
  const { setDialogView, setOpenDialog, setOpen } = useFilterContext();

  return (
    <Command>
      <div className="border-b bg-background">
        <CommandPrimitive.Input
          autoFocus={focusOnMount}
          placeholder={label}
          className={filterInputClass}
        />
      </div>
      <CommandList className="m-1 max-h-72">
        {FIXED_DATES.map((date) => (
          <CommandItem
            key={date}
            value={`${date} ${getDisplayValue(date)}`}
            onSelect={() => onSelect(date)}
            className={cn(filterItemClass, selected === date && filterActiveClass)}
          >
            {getDisplayValue(date)}
            {selected === date && <CheckIcon className="ml-auto text-primary" />}
          </CommandItem>
        ))}
        <CommandItem
          className={filterItemClass}
          value="custom-date-or-timeframe"
          onSelect={() => {
            setOpen(false);
            setDialogView(filterKey);
            setOpenDialog(true);
          }}
        >
          {`${label} сонгох...`}
        </CommandItem>
      </CommandList>
    </Command>
  );
};
