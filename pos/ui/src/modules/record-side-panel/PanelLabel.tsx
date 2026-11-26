import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { cn } from '@/lib/utils';
import { usePanelExpansion } from './PanelExpansion';

/** Whether the element's text is cut off by its line clamp. */
const useIsClamped = () => {
  const ref = useRef<HTMLSpanElement>(null);
  const [isClamped, setIsClamped] = useState(false);

  useEffect(() => {
    const element = ref.current;

    if (!element) return;

    const observer = new ResizeObserver(() =>
      setIsClamped(element.scrollHeight > element.clientHeight + 1),
    );

    observer.observe(element);

    return () => observer.disconnect();
  }, []);

  return { ref, isClamped };
};

/** A field's label: two lines at most, the rest on hover, all of it once the panel expands. */
export const PanelLabel = ({
  children,
  className,
}: {
  children: ReactNode;
  className?: string;
}) => {
  const { expanded } = usePanelExpansion();
  const { ref, isClamped } = useIsClamped();

  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            ref={ref}
            className={cn(
              'my-1 block min-w-0 wrap-break-word',
              !expanded && 'line-clamp-2',
              className,
            )}
          >
            {children}
          </span>
        </TooltipTrigger>
        {isClamped && !expanded && <TooltipContent>{children}</TooltipContent>}
      </Tooltip>
    </TooltipProvider>
  );
};
