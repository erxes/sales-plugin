import { IconLock } from '@tabler/icons-react';
import { cn, IconTip } from 'erxes-ui';

/** A lock whose tooltip says why something can't be done; screen readers read the why. */
export const LockTip = ({ why, className }: { why: string; className?: string }) => (
  <IconTip label={why}>
    <span className={cn('flex shrink-0 text-muted-foreground', className)}>
      <IconLock aria-hidden="true" className="size-3.5" />
      <span className="sr-only">{why}</span>
    </span>
  </IconTip>
);
