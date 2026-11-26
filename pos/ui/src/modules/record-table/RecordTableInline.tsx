import { MoreHorizontalIcon, type LucideIcon } from 'lucide-react';
import type { ButtonHTMLAttributes, HTMLAttributes } from 'react';
import { Button, type ButtonProps } from '@/components/ui/button';
import { cn } from '@/lib/utils';

/** A cell's content, padded and cut to one line. */
export const RecordTableInlineCell = ({ className, ...props }: HTMLAttributes<HTMLDivElement>) => (
  <div
    className={cn(
      'flex h-8 w-full items-center gap-2 overflow-hidden px-2 text-left font-normal',
      className,
    )}
    {...props}
  />
);

/** The cell's link to the record, such as its number; a click does not reach the row. */
export const RecordTableInlineAnchor = ({
  className,
  onClick,
  children,
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement>) => (
  <button
    type="button"
    onClick={(event) => {
      event.stopPropagation();
      onClick?.(event);
    }}
    className={cn(
      'inline-flex h-6 w-fit min-w-32 max-w-full items-center truncate rounded-sm border border-border/60 bg-accent px-2 text-left text-[13px] font-medium transition-colors hover:border-border hover:bg-muted focus-visible:shadow-focus focus-visible:outline-hidden',
      className,
    )}
    {...props}
  >
    <span className="truncate">{children}</span>
  </button>
);

/** A column's header: its icon and label, which the column menu shows too. */
export const RecordTableInlineHead = ({
  icon: Icon,
  label,
}: {
  icon?: LucideIcon;
  label: string;
}) => (
  <div className="flex items-center gap-1">
    {Icon && <Icon aria-hidden="true" className="size-4" />}
    {label}
  </div>
);

/** The row's actions button, for the `more` column. */
export const RecordTableMoreButton = ({ className, children, ...props }: ButtonProps) => (
  <Button
    type="button"
    variant="ghost"
    size="icon"
    aria-label="Үйлдлүүд"
    className={cn(
      'h-8 w-full rounded-none focus-visible:shadow-focus focus-visible:outline-transparent focus-visible:ring-0 focus-visible:ring-offset-0',
      className,
    )}
    {...props}
  >
    {children ?? <MoreHorizontalIcon className="size-4 text-muted-foreground" />}
  </Button>
);
