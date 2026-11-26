import type { ComponentProps } from 'react';
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip';
import { formatDate } from '@/lib/dates';
import { formatRelativeDate, formatRelativeDateShort } from './formatRelativeDate';

/** Its children (`RelativeDateDisplay.Value`), with the exact date and time on hover. */
const RelativeDateDisplayTooltip = ({
  value,
  ...props
}: Omit<ComponentProps<typeof TooltipTrigger>, 'value'> & { value: Date | null | undefined }) => {
  if (!value) return null;

  return (
    <TooltipProvider delayDuration={100}>
      <Tooltip>
        <TooltipTrigger className="truncate" {...props} />
        <TooltipContent className="tabular-nums">{formatDate(value)}</TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
};

/** How long ago `value` is: `5 минутын өмнө`, or with `isShort`, `5 минут`. */
const RelativeDateDisplayValue = ({
  value,
  isShort,
}: {
  value: Date | null | undefined;
  isShort?: boolean;
}) => {
  if (!value) return null;

  return isShort ? formatRelativeDateShort(value) : formatRelativeDate(value);
};

export const RelativeDateDisplay = Object.assign(RelativeDateDisplayTooltip, {
  Value: RelativeDateDisplayValue,
});
