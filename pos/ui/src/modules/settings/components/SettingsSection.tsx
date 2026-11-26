import type { LucideIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

/** erxes 3.0's settings card: an icon, a title and what it holds, then its rows. */
export const SettingsSection = ({
  title,
  description,
  Icon,
  children,
}: {
  title: string;
  description?: string;
  Icon?: LucideIcon;
  children?: ReactNode;
}) => (
  <section className="overflow-hidden rounded-xl border bg-card">
    <div className="flex items-center gap-3 px-4 py-3.5">
      {Icon && (
        <div className="flex size-8 flex-none items-center justify-center rounded-lg bg-muted">
          <Icon className="size-4" strokeWidth={1.75} aria-hidden />
        </div>
      )}
      <div className="min-w-0">
        <h3 className="text-[13px] font-semibold leading-none">{title}</h3>
        {description && <p className="mt-1 text-[11px] text-muted-foreground">{description}</p>}
      </div>
    </div>
    {Boolean(children) && <div className="border-t p-2">{children}</div>}
  </section>
);

/** One setting in a card: its name and what it does, its control, and anything shown under it. */
export const SettingsRow = ({
  title,
  description,
  htmlFor,
  control,
  children,
}: {
  title: string;
  description?: string;
  htmlFor?: string;
  control?: ReactNode;
  children?: ReactNode;
}) => (
  <div className="rounded-lg p-2 transition-colors duration-150 hover:bg-muted/50">
    <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
      <label htmlFor={htmlFor} className={cn('min-w-0 flex-1', htmlFor && 'cursor-pointer')}>
        <span className="block text-xs font-medium leading-snug">{title}</span>
        {description && (
          <span className="mt-0.5 block text-[11px] leading-snug text-muted-foreground">
            {description}
          </span>
        )}
      </label>
      {Boolean(control) && <div className="flex flex-none items-center gap-2">{control}</div>}
    </div>
    {Boolean(children) && <div className="mt-3">{children}</div>}
  </div>
);
