import { XIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** A small fact on the loyalty row, removable when `onRemove` is given. */
export const Chip = ({
  children,
  tone = 'muted',
  onRemove,
  disabled,
}: {
  children: ReactNode;
  tone?: 'muted' | 'accent' | 'danger';
  onRemove?: () => void;
  disabled?: boolean;
}) => (
  <span
    className={cn(
      'inline-flex max-w-full items-center gap-1 rounded-sm px-1.5 py-0.5',
      tone === 'muted' && 'bg-neutral-100 text-neutral-700',
      tone === 'accent' && 'bg-indigo-50 text-indigo-700',
      tone === 'danger' && 'bg-red-50 text-red-600',
    )}
  >
    <span className="flex min-w-0 items-center gap-1 truncate">{children}</span>
    {onRemove && (
      <button type="button" aria-label="Хасах" disabled={disabled} onClick={onRemove}>
        <XIcon className="h-3 w-3" />
      </button>
    )}
  </span>
);
