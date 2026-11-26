import type { HTMLAttributes } from 'react';
import { cn } from '@/lib/utils';

/** A key the cashier can press, such as the filter's `F`. */
export const Kbd = ({ className, ...props }: HTMLAttributes<HTMLElement>) => (
  <kbd
    className={cn(
      'inline-flex h-5 items-center justify-center rounded-sm bg-muted px-1 font-mono text-[0.7rem] text-muted-foreground shadow-xs',
      className,
    )}
    {...props}
  />
);
