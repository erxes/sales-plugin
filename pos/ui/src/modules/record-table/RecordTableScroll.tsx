import { useEffect, useRef, type HTMLAttributes, type Ref } from 'react';
import { cn } from '@/lib/utils';
import { useRecordTable } from './recordTableContext';

const innerWidth = (element: HTMLElement) => {
  const style = getComputedStyle(element);

  return (
    element.clientWidth -
    Number.parseFloat(style.paddingLeft) -
    Number.parseFloat(style.paddingRight)
  );
};

/** The table's scroll area; the columns stretch to its width. */
export const RecordTableScroll = ({
  className,
  ref,
  ...props
}: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) => {
  const { setAvailableWidth } = useRecordTable();
  const innerRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const element = innerRef.current;

    if (!element) return;

    const observer = new ResizeObserver(() => setAvailableWidth(innerWidth(element)));

    observer.observe(element);

    return () => observer.disconnect();
  }, [setAvailableWidth]);

  return (
    <div
      ref={(element) => {
        innerRef.current = element;

        if (typeof ref === 'function') ref(element);
        else if (ref) ref.current = element;
      }}
      className={cn('h-full w-full overflow-auto pb-3 pr-3', className)}
      {...props}
    />
  );
};
