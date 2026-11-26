import type { HTMLAttributes, Ref, TdHTMLAttributes, ThHTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** A record table's parts: bordered cells on the sidebar tint, a row per `h-cell`. */
export const Table = ({ className, ...props }: HTMLAttributes<HTMLTableElement>) => (
  <table
    className={cn(
      'w-full table-fixed border-separate border-spacing-0 bg-sidebar text-[13px]',
      className,
    )}
    {...props}
  />
);

export const TableHeader = (props: HTMLAttributes<HTMLTableSectionElement>) => <thead {...props} />;

export const TableBody = (props: HTMLAttributes<HTMLTableSectionElement>) => <tbody {...props} />;

export const TableRow = ({
  className,
  ...props
}: HTMLAttributes<HTMLTableRowElement> & { ref?: Ref<HTMLTableRowElement> }) => (
  <tr
    className={cn(
      'group/table-row transition-colors [&>td:first-child]:border-l [&>td]:border-b',
      className,
    )}
    {...props}
  />
);

export const TableHead = ({ className, ...props }: ThHTMLAttributes<HTMLTableCellElement>) => (
  <th
    className={cn(
      'h-9 bg-sidebar px-2 text-left align-middle font-mono text-xs font-semibold uppercase text-zinc-400 dark:text-zinc-500',
      className,
    )}
    {...props}
  />
);

export const TableCell = ({ className, ...props }: TdHTMLAttributes<HTMLTableCellElement>) => (
  <td
    className={cn(
      'h-cell overflow-hidden whitespace-nowrap border-r bg-background p-0 align-middle group-hover/table-row:bg-muted group-data-[state=selected]/table-row:bg-primary/10',
      className,
    )}
    {...props}
  />
);
