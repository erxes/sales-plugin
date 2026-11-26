import { Command as CommandPrimitive } from 'cmdk';
import { useAtom, useAtomValue, useSetAtom } from 'jotai';
import { ChevronLeftIcon, ChevronRightIcon, ListFilterIcon, SearchIcon } from 'lucide-react';
import { createContext, use, useEffect, type ComponentProps, type ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { CommandItem } from '@/components/ui/command';
import { Dialog } from '@/components/ui/dialog';
import { Kbd } from '@/components/ui/kbd';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { filterActiveClass, filterInputClass, filterItemClass } from './filterClassNames';
import { useFilterContext } from './FilterProvider';
import {
  filterDialogViewState,
  filterPopoverViewState,
  openDialogState,
  openPopoverState,
} from './filterStates';

const FILTER_LABEL = 'Шүүлтүүр';

const isEditableTarget = (target: EventTarget | null) =>
  target instanceof HTMLElement &&
  (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName));

/** The button that opens the filter popover; it shrinks to its icon once a filter is on. */
export const FilterTrigger = ({
  isFiltered,
  className,
  ...props
}: ComponentProps<typeof Button> & { isFiltered?: boolean }) => (
  <TooltipProvider>
    <Tooltip delayDuration={0}>
      <TooltipTrigger asChild>
        <PopoverTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            aria-label={FILTER_LABEL}
            className={cn(
              'h-7 gap-2 rounded text-[13px] font-medium',
              isFiltered ? '-ml-1.5 w-7 px-0' : '-ml-2 px-2',
              className,
            )}
            {...props}
          >
            <ListFilterIcon className="size-4" />
            {!isFiltered && FILTER_LABEL}
          </Button>
        </PopoverTrigger>
      </TooltipTrigger>
      <TooltipContent>{FILTER_LABEL}</TooltipContent>
    </Tooltip>
  </TooltipProvider>
);

/** The filter popover; `F` opens it anywhere outside a field or a dialog. */
export const FilterPopover = ({ children }: { children: ReactNode }) => {
  const { id } = useFilterContext();
  const [open, setOpen] = useAtom(openPopoverState(id));
  const setView = useSetAtom(filterPopoverViewState(id));

  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.key.toLowerCase() !== 'f' ||
        event.metaKey ||
        event.ctrlKey ||
        event.altKey ||
        isEditableTarget(event.target) ||
        document.querySelector('[role=dialog]')
      )
        return;

      event.preventDefault();
      setView('root');
      setOpen(true);
    };

    document.addEventListener('keydown', onKeyDown);

    return () => document.removeEventListener('keydown', onKeyDown);
  }, [setOpen, setView]);

  return (
    <Popover
      open={open}
      onOpenChange={(next) => {
        setOpen(next);

        if (next) setView('root');
      }}
    >
      {children}
    </Popover>
  );
};

export const FilterContent = ({ className, ...props }: ComponentProps<typeof PopoverContent>) => (
  <PopoverContent
    align="start"
    sideOffset={8}
    {...props}
    className={cn(
      'w-(--radix-popper-anchor-width) min-w-72 max-w-96 overflow-hidden rounded-md bg-background p-0',
      className,
    )}
  />
);

/** A filter in the popover's list: it opens that filter's view, or its dialog with `inDialog`. */
export const FilterItem = ({
  children,
  value,
  label,
  inDialog,
  className,
  active,
  ...props
}: Omit<ComponentProps<typeof CommandItem>, 'value'> & {
  value: string;
  label?: string;
  inDialog?: boolean;
  active?: boolean;
}) => {
  const { setDialogView, setOpenDialog, setOpen, setView } = useFilterContext();

  const onSelect = () => {
    if (!inDialog) {
      setView(value);

      return;
    }

    setDialogView(value);
    setOpenDialog(true);
    setOpen(false);
  };

  return (
    <CommandItem
      value={label ?? value}
      onSelect={onSelect}
      className={cn(filterItemClass, active && filterActiveClass, className)}
      {...props}
    >
      {children}
      <ChevronRightIcon className="ml-auto" />
    </CommandItem>
  );
};

/** An action in the popover's list that closes the popover when picked. */
export const FilterCommandItem = ({
  className,
  onSelect,
  ...props
}: ComponentProps<typeof CommandItem>) => {
  const { setOpen } = useFilterContext();

  return (
    <CommandItem
      className={cn(filterItemClass, className)}
      onSelect={(value) => {
        setOpen(false);
        onSelect?.(value);
      }}
      {...props}
    />
  );
};

/** The popover's search field, with the `F` hint. */
export const FilterCommandInput = ({
  className,
  hotkey = true,
  ...props
}: ComponentProps<typeof CommandPrimitive.Input> & { hotkey?: boolean }) => (
  <div className="relative border-b bg-background">
    <CommandPrimitive.Input
      autoFocus
      className={cn(filterInputClass, hotkey && 'pr-8', className)}
      {...props}
    />
    {hotkey && (
      <Kbd className="absolute right-2 top-1/2 h-5 min-w-5 -translate-y-1/2 rounded-md border border-foreground/20 bg-foreground/10 font-sans text-xs text-foreground opacity-70 shadow-none">
        F
      </Kbd>
    )}
  </div>
);

const FilterBackButton = () => {
  const { setView } = useFilterContext();

  return (
    <button
      type="button"
      onClick={() => setView('root')}
      className="flex h-8 w-full items-center gap-1 border-b px-2 text-[13px] text-muted-foreground hover:text-foreground"
    >
      <ChevronLeftIcon className="size-4" />
      Буцах
    </button>
  );
};

const FilterViewNesting = createContext(false);

/** What the popover (or with `inDialog`, the dialog) shows while `filterKey` is its view. */
export const FilterView = ({
  children,
  filterKey = 'root',
  inDialog,
}: {
  children: ReactNode;
  filterKey?: string;
  inDialog?: boolean;
}) => {
  const { id } = useFilterContext();
  const view = useAtomValue(filterPopoverViewState(id));
  const dialogView = useAtomValue(filterDialogViewState(id));
  const isNested = use(FilterViewNesting);

  if ((inDialog ? dialogView : view) !== filterKey) return null;

  if (inDialog || filterKey === 'root' || isNested) return children;

  return (
    <FilterViewNesting value>
      <FilterBackButton />
      {children}
    </FilterViewNesting>
  );
};

/** The dialog that holds the filters picked in a dialog: search text and date ranges. */
export const FilterDialog = ({ children }: { children: ReactNode }) => {
  const { id, setOpenDialog, resetFilterState } = useFilterContext();
  const open = useAtomValue(openDialogState(id));

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        setOpenDialog(next);

        if (!next) resetFilterState();
      }}
    >
      {children}
    </Dialog>
  );
};

export const FilterSearchValueTrigger = () => (
  <FilterItem value="searchValue" label="Хайх" inDialog>
    <SearchIcon />
    Хайх
  </FilterItem>
);
