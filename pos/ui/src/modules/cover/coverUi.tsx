import type { ReactNode } from 'react';
import { formatNum } from '@/lib/money';
import { cn } from '@/lib/utils';

/** A count or an amount typed in: nothing below zero, empty for zero. */
export const AmountInput = ({
  value,
  onChange,
  label,
  whole = false,
  className,
}: {
  value: number;
  onChange: (value: number) => void;
  label: string;
  /** A count of notes, which can't be a fraction. */
  whole?: boolean;
  className?: string;
}) => (
  <input
    aria-label={label}
    type="number"
    inputMode={whole ? 'numeric' : 'decimal'}
    min={0}
    step={whole ? 1 : 'any'}
    placeholder="0"
    value={value || ''}
    onFocus={(event) => event.target.select()}
    onChange={(event) => {
      // Empty or half typed reads as NaN: nothing counted.
      const typed = event.target.valueAsNumber;
      const next = Number.isFinite(typed) && typed > 0 ? typed : 0;

      onChange(whole ? Math.trunc(next) : next);
    }}
    className={cn(
      'h-7 w-full rounded-sm border-0 bg-muted/60 px-2 text-right text-[13px] font-medium tabular-nums shadow-none outline-hidden transition-[background-color,box-shadow] [appearance:textfield] placeholder:text-zinc-400 hover:bg-accent focus:bg-background focus:shadow-focus disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:bg-muted/60 [&::-webkit-inner-spin-button]:appearance-none [&::-webkit-outer-spin-button]:appearance-none',
      className,
    )}
  />
);

/**
 * What was sold less what was counted: short in red, over in amber, even in green. `pending` when
 * nothing was counted against a sale yet.
 */
export const Difference = ({ value, pending = false }: { value: number; pending?: boolean }) => {
  if (pending) return <span className="text-muted-foreground">Тоолоогүй</span>;

  let sign = '';

  if (value > 0) sign = '−';
  else if (value < 0) sign = '+';

  return (
    <span
      className={cn(
        'font-semibold tabular-nums',
        value === 0 && 'text-success',
        value > 0 && 'text-destructive',
        value < 0 && 'text-amber-600',
      )}
    >
      {sign}
      {formatNum(Math.abs(value))}
    </span>
  );
};

/** A titled block in a tab, with its action on the right. */
export const CoverBlock = ({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  action?: ReactNode;
  children: ReactNode;
}) => (
  <section className="flex min-w-0 flex-col gap-2">
    <div className="flex min-h-7 items-center gap-3">
      <div className="flex min-w-0 flex-1 items-baseline gap-2">
        <h2 className="flex-none text-[13px] font-medium">{title}</h2>
        {description && <p className="truncate text-xs text-muted-foreground">{description}</p>}
      </div>
      {action && <div className="flex-none">{action}</div>}
    </div>
    {children}
  </section>
);
