import { cva, type VariantProps } from 'class-variance-authority';
import { Loader2 } from 'lucide-react';
import { AnimatePresence, m } from 'motion/react';
import type { ButtonHTMLAttributes, ElementType, Ref } from 'react';
import { cn } from '@/lib/utils';

export const buttonVariants = cva(
  'inline-flex items-center justify-center rounded-md font-medium transition-colors focus-visible:outline-hidden focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-50 disabled:pointer-events-none ring-offset-background',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'border border-input hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        link: 'underline-offset-4 hover:underline text-primary',
      },
      size: {
        default: 'h-10 py-2 px-4',
        sm: 'h-9 px-3 rounded-md',
        lg: 'h-11 px-8 rounded-md text-sm font-extrabold',
        icon: 'h-9 w-9',
      },
    },
    defaultVariants: { variant: 'default', size: 'default' },
  },
);

const animateVariants = {
  initial: { width: 0, opacity: 0 },
  animate: { width: 'auto', opacity: 1 },
};

export interface ButtonProps
  extends ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  /** Renders as another element, such as a router `Link` (pass its props too). */
  Component?: ElementType;
  to?: string;
  href?: string;
  target?: string;
  loading?: boolean;
  iconOnly?: boolean;
  ref?: Ref<HTMLButtonElement>;
}

export const Button = ({
  className,
  variant,
  size,
  Component = 'button',
  children,
  loading,
  disabled,
  iconOnly,
  ...rest
}: ButtonProps) => (
  <Component
    {...rest}
    className={cn(buttonVariants({ variant, size, className }))}
    disabled={Boolean(disabled) || Boolean(loading)}
  >
    <AnimatePresence>
      {loading && (
        <m.div
          initial="initial"
          animate="animate"
          exit="initial"
          variants={iconOnly ? undefined : animateVariants}
          className={cn('overflow-hidden', !iconOnly && '-ml-1')}
        >
          <Loader2 className={cn('h-4 w-4 animate-spin', !iconOnly && 'mr-2')} />
        </m.div>
      )}
    </AnimatePresence>
    {!(iconOnly && loading) && children}
  </Component>
);
