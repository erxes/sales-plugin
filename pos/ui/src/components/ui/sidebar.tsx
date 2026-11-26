import { cva, type VariantProps } from 'class-variance-authority';
import { Slot } from 'radix-ui';
import type { ComponentProps } from 'react';
import { cn } from '@/lib/utils';

/** erxes 3.0's sidebar parts: a group of menu items and the buttons in it. */
export const SidebarGroup = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-sidebar="group"
    className={cn('relative flex w-full min-w-0 flex-col px-4 py-3', className)}
    {...props}
  />
);

export const SidebarGroupContent = ({ className, ...props }: ComponentProps<'div'>) => (
  <div
    data-sidebar="group-content"
    className={cn('w-full text-[13px] leading-4', className)}
    {...props}
  />
);

export const SidebarMenu = ({ className, ...props }: ComponentProps<'ul'>) => (
  <ul
    data-sidebar="menu"
    className={cn('flex w-full min-w-0 flex-col gap-1', className)}
    {...props}
  />
);

export const SidebarMenuItem = ({ className, ...props }: ComponentProps<'li'>) => (
  <li
    data-sidebar="menu-item"
    className={cn('group/menu-item relative min-w-0', className)}
    {...props}
  />
);

const sidebarMenuButtonVariants = cva(
  'peer/menu-button flex w-full min-w-0 max-w-full items-center gap-2 overflow-hidden rounded p-2 text-left font-medium outline-hidden transition-[width,height,padding] hover:bg-accent focus-visible:ring-2 active:bg-accent disabled:pointer-events-none disabled:opacity-50 aria-disabled:pointer-events-none aria-disabled:opacity-50 data-[active=true]:bg-primary/10 data-[active=true]:text-primary data-[active=true]:[&>svg]:text-primary [&>svg]:transition-transform active:[&>svg]:scale-90 [&>span:last-child]:truncate [&>svg]:size-4 [&>svg]:shrink-0',
  {
    variants: {
      size: {
        default: 'h-7 text-[13px] leading-4',
        lg: 'h-8 text-[13px] leading-4',
      },
    },
    defaultVariants: { size: 'default' },
  },
);

export const SidebarMenuButton = ({
  asChild = false,
  isActive = false,
  size,
  className,
  ...props
}: ComponentProps<'button'> & {
  asChild?: boolean;
  isActive?: boolean;
} & VariantProps<typeof sidebarMenuButtonVariants>) => {
  const Comp = asChild ? Slot.Root : 'button';

  return (
    <Comp
      data-sidebar="menu-button"
      data-active={isActive}
      className={cn(sidebarMenuButtonVariants({ size }), className)}
      {...props}
    />
  );
};
