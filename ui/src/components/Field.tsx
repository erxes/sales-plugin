import { Label, Switch } from 'erxes-ui';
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

/** A switch with its label beside it. */
export const SwitchField = ({
  label,
  checked,
  onChange,
  disabled,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}) => (
  <span className="flex items-center gap-2 text-sm">
    <Switch checked={checked} aria-label={label} disabled={disabled} onCheckedChange={onChange} />
    {label}
  </span>
);
