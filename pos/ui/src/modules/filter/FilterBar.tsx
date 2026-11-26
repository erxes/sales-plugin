import { SearchIcon, XIcon } from 'lucide-react';
import type { ComponentProps, HTMLAttributes } from 'react';
import { z } from 'zod';
import { Button } from '@/components/ui/button';
import { useQueryState } from '@/hooks/useQueryState';
import { cn } from '@/lib/utils';
import { useFilterContext } from './FilterProvider';
import { useFilterQueryState } from './useFilterQueryState';

/** The row of filters that are on, after the filter button. */
export const FilterBar = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div className={cn('flex flex-1 flex-wrap items-center gap-2', className)} {...props} />
);

const FilterBarClose = ({
  className,
  filterKey,
  ...props
}: ComponentProps<typeof Button> & { filterKey: string }) => {
  const [, setFilter] = useFilterQueryState(filterKey, z.string());

  return (
    <Button
      type="button"
      variant="ghost"
      aria-label="Шүүлтүүр арилгах"
      className={cn('h-7 w-7 rounded-none rounded-r bg-background p-0', className)}
      onClick={() => setFilter(null)}
      {...props}
    >
      <XIcon className="size-4" />
    </Button>
  );
};

/** One filter that is on: its name, its value and a button that clears it. Hidden while off. */
export const FilterBarItem = ({
  className,
  queryKey,
  children,
  ...props
}: HTMLAttributes<HTMLDivElement> & { queryKey: string }) => {
  const [value] = useQueryState(queryKey, z.string());

  if (!value) return null;

  return (
    <div
      className={cn(
        'flex h-7 items-stretch gap-px rounded bg-muted text-[13px] font-medium shadow-xs',
        className,
      )}
      {...props}
    >
      {children}
      <FilterBarClose filterKey={queryKey} />
    </div>
  );
};

export const FilterBarName = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      'flex w-fit items-center gap-2 rounded-l bg-background px-2 [&>svg]:size-4',
      className,
    )}
    {...props}
  />
);

/** A filter's value in the bar; with `inDialog`, a click opens its dialog. */
export const FilterBarButton = ({
  className,
  inDialog,
  filterKey,
  onClick,
  ...props
}: ComponentProps<typeof Button> & { inDialog?: boolean; filterKey?: string }) => {
  const { setDialogView, setOpenDialog } = useFilterContext();

  return (
    <Button
      type="button"
      variant="ghost"
      className={cn(
        'h-7 max-w-72 rounded-none bg-background px-3 text-[13px] font-medium outline-hidden transition-[color,box-shadow] focus-visible:z-10 focus-visible:shadow-focus focus-visible:outline-transparent focus-visible:ring-0 focus-visible:ring-offset-0',
        className,
      )}
      onClick={(event) => {
        if (inDialog) {
          setDialogView(filterKey ?? 'root');
          setOpenDialog(true);
        }

        onClick?.(event);
      }}
      {...props}
    />
  );
};

export const FilterSearchValueBarItem = () => {
  const [searchValue] = useQueryState('searchValue', z.string());

  return (
    <FilterBarItem queryKey="searchValue">
      <FilterBarName>
        <SearchIcon />
        Хайх
      </FilterBarName>
      <FilterBarButton filterKey="searchValue" inDialog>
        <span className="truncate">{searchValue}</span>
      </FilterBarButton>
    </FilterBarItem>
  );
};
