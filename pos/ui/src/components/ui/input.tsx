import type { InputHTMLAttributes, Ref } from 'react';
import { cn } from '@/lib/utils';

export const Input = ({
  className,
  type,
  focus = true,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { focus?: boolean; ref?: Ref<HTMLInputElement> }) => (
  <input
    type={type}
    className={cn(
      'flex h-10 w-full rounded-md border border-input bg-background px-3 py-2 transition-[color,box-shadow,border-color] file:border-0 file:bg-transparent file:font-medium placeholder:text-muted-foreground  disabled:cursor-not-allowed disabled:opacity-50',
      focus
        ? 'focus-visible:outline-hidden focus-visible:border-primary focus-visible:shadow-focus'
        : 'focus-visible:outline-hidden',
      className,
    )}
    {...props}
  />
);
