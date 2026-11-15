import type { ReactNode } from 'react';

/** A small heading over a group of rows, as core's panel groups a record's fields. */
export const FormSection = ({
  title,
  action,
  children,
}: {
  title: string;
  /** A control at the heading's end, such as "Add rule". */
  action?: ReactNode;
  children: ReactNode;
}) => (
  <section className="flex flex-col gap-1 pt-3" aria-label={title}>
    <h3 className="flex min-h-7 items-center gap-2 text-xs font-medium text-muted-foreground">
      <span className="flex-1">{title}</span>
      {action}
    </h3>
    {children}
  </section>
);
