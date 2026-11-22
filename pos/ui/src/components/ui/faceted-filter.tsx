import { CheckIcon, PlusCircleIcon } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import {
  Command,
  CommandEmpty,
  CommandGroup,
  CommandInput,
  CommandItem,
  CommandList,
  CommandSeparator,
} from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Separator } from '@/components/ui/separator';
import { cn } from '@/lib/utils';

interface Option {
  label: string;
  value: string;
}

/** What the trigger shows of the picked options: their labels, or how many. */
const Picked = ({ options, values }: { options: Option[]; values: string[] }) => (
  <>
    <Separator orientation="vertical" className="mx-2 h-4" />
    <Badge variant="secondary" className="rounded-sm px-1 font-normal lg:hidden">
      {values.length}
    </Badge>
    <div className="hidden space-x-1 lg:flex">
      {values.length > 2 ? (
        <Badge variant="secondary" className="rounded-sm px-1 font-normal">
          {values.length} selected
        </Badge>
      ) : (
        options
          .filter((option) => values.includes(option.value))
          .map((option) => (
            <Badge variant="secondary" key={option.value} className="rounded-sm px-1 font-normal">
              {option.label}
            </Badge>
          ))
      )}
    </div>
  </>
);

const Options = ({
  options,
  values,
  onSelect,
}: {
  options: Option[];
  values: string[];
  onSelect: (value: string[]) => void;
}) => (
  <CommandGroup>
    {options.map((option) => {
      const isSelected = values.includes(option.value);

      return (
        <CommandItem
          key={option.value}
          onSelect={() =>
            onSelect(
              isSelected
                ? values.filter((value) => value !== option.value)
                : [...values, option.value],
            )
          }
        >
          <div
            className={cn(
              'mr-2 flex h-4 w-4 items-center justify-center rounded-sm border border-primary',
              isSelected ? 'bg-primary text-primary-foreground' : 'opacity-50 [&_svg]:invisible',
            )}
          >
            <CheckIcon className="h-4 w-4" />
          </div>
          <span>{option.label}</span>
        </CommandItem>
      );
    })}
  </CommandGroup>
);

/** Picks several of `options`; the trigger shows what is picked. */
export const FacetedFilter = ({
  onSelect,
  title,
  options,
  values = [],
  className,
}: {
  title?: string;
  options: Option[];
  onSelect: (value: string[]) => void;
  values?: string[];
  className?: string;
}) => (
  <Popover>
    <PopoverTrigger asChild>
      <Button
        variant="outline"
        size="sm"
        className={cn('h-10 w-full justify-start border-dashed', className)}
      >
        <PlusCircleIcon className="mr-2 h-4 w-4" />
        {title}
        {values.length > 0 && <Picked options={options} values={values} />}
      </Button>
    </PopoverTrigger>
    <PopoverContent className="w-[200px] p-0" align="start">
      <Command>
        <CommandInput placeholder={title} />
        <CommandList>
          <CommandEmpty>No results found.</CommandEmpty>
          <Options options={options} values={values} onSelect={onSelect} />
          {values.length > 0 && (
            <>
              <CommandSeparator />
              <CommandGroup>
                <CommandItem onSelect={() => onSelect([])} className="justify-center text-center">
                  Clear filters
                </CommandItem>
              </CommandGroup>
            </>
          )}
        </CommandList>
      </Command>
    </PopoverContent>
  </Popover>
);
