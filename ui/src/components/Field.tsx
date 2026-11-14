import { Label } from 'erxes-ui';
import type { ReactNode } from 'react';

/** A form control with its label above; `id` ties the label to the control. */
export const Field = ({
  id,
  label,
  hint,
  children,
}: {
  id?: string;
  label: string;
  hint?: string;
  children: ReactNode;
}) => (
  <span className="flex flex-col gap-1.5">
    <Label htmlFor={id}>{label}</Label>
    {children}
    {hint && <span className="text-xs text-muted-foreground">{hint}</span>}
  </span>
);
