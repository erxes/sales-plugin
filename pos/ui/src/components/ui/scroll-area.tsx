import { useAtomValue } from 'jotai';
import type { ComponentProps } from 'react';
import { ScrollArea as ScrollAreaPrimitive } from 'radix-ui';
import { cn } from '@/lib/utils';
import { scrollWidthAtom } from '@/store/ui.store';

// The vertical bar takes the device's scroll width, as the old client let a touch screen widen it.
const ScrollBar = ({
  className,
  orientation = 'vertical',
  ...props
}: ComponentProps<typeof ScrollAreaPrimitive.ScrollAreaScrollbar>) => {
  const width = useAtomValue(scrollWidthAtom);
  const vertical = orientation === 'vertical';

  return (
    <ScrollAreaPrimitive.ScrollAreaScrollbar
      orientation={orientation}
      className={cn(
        'flex touch-none select-none transition-colors bg-neutral-100 rounded-sm',
        vertical && 'h-full p-[1px]',
        vertical && width <= 8 && 'w-2.5 max-w-[10px]',
        !vertical && 'h-1 border-t border-t-transparent p-[1px]',
        className,
      )}
      style={vertical ? { width } : undefined}
      {...props}
    >
      <ScrollAreaPrimitive.ScrollAreaThumb
        className={cn('relative rounded-full bg-neutral-300', vertical && 'flex-1')}
      />
    </ScrollAreaPrimitive.ScrollAreaScrollbar>
  );
};

export const ScrollArea = ({
  className,
  children,
  orientation,
  type,
  ...props
}: ComponentProps<typeof ScrollAreaPrimitive.Root> & {
  orientation?: 'vertical' | 'horizontal';
}) => {
  const width = useAtomValue(scrollWidthAtom);

  return (
    <ScrollAreaPrimitive.Root
      className={cn('relative overflow-hidden rounded-xs', className)}
      type={type ?? (width > 8 ? 'always' : undefined)}
      {...props}
    >
      {/* Radix lays the content out as a table, which widens it to its longest line; a list that
          scrolls only down keeps to the viewport's width, so a long line truncates instead. */}
      <ScrollAreaPrimitive.Viewport
        className={cn(
          'h-full w-full rounded-[inherit]',
          orientation !== 'horizontal' && '[&>div]:block!',
        )}
      >
        {children}
      </ScrollAreaPrimitive.Viewport>
      <ScrollBar orientation={orientation} />
      <ScrollAreaPrimitive.Corner />
    </ScrollAreaPrimitive.Root>
  );
};
