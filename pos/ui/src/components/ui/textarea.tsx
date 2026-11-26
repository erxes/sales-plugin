import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

export const Textarea = ({ className, ...props }: ComponentProps<'textarea'>) => (
  <textarea
    className={cn(
      'flex min-h-[80px] w-full rounded-md border border-input bg-background px-3 py-2 transition-[color,box-shadow,border-color] placeholder:text-muted-foreground focus-visible:outline-hidden focus-visible:border-primary focus-visible:shadow-focus disabled:cursor-not-allowed disabled:opacity-50',
      className,
    )}
    {...props}
  />
);
