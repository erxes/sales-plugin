import type { Icon } from '@tabler/icons-react';
import { Button, Label, Sheet, Spinner, Switch } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * A form in the side panel, as core's panels have them: the title, one row per
 * field, then Cancel and Save. Nothing saves until Save; the API's error shows
 * in a toast (`useMutationHandlers`).
 */
export const FormSheet = ({
  title,
  description,
  size = 'lg',
  saving,
  canSave = true,
  onSave,
  onClose,
  children,
}: {
  title: string;
  /** Read by screen readers only unless given. */
  description?: string;
  /** `xl` for a form with repeated sections (rules, places). */
  size?: 'lg' | 'xl';
  saving: boolean;
  canSave?: boolean;
  onSave: () => void;
  onClose: () => void;
  children: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size={size}>
        <form
          className="flex h-full min-h-0 flex-col"
          onSubmit={(event) => {
            event.preventDefault();

            if (canSave) onSave();
          }}
        >
          <Sheet.Header>
            <Sheet.Title>{title}</Sheet.Title>
            <Sheet.Description className={description ? undefined : 'sr-only'}>
              {description ?? title}
            </Sheet.Description>
            <Sheet.Close />
          </Sheet.Header>
          <Sheet.Content className="min-h-0 flex-1 overflow-y-auto">
            <div className="flex flex-col gap-1">{children}</div>
          </Sheet.Content>
          <Sheet.Footer className="flex items-center justify-end">
            <Button type="button" variant="ghost" onClick={onClose}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={saving || !canSave}>
              {saving && <Spinner size="sm" />}
              {t('save', 'Save')}
            </Button>
          </Sheet.Footer>
        </form>
      </Sheet.View>
    </Sheet>
  );
};

/**
 * One field: its icon and label in the left column, the control on the right,
 * a hint under the control. `id` ties the label to an input; pickers name
 * themselves.
 */
export const FormRow = ({
  id,
  label,
  icon: RowIcon,
  required,
  hint,
  children,
}: {
  id?: string;
  label: string;
  icon: Icon;
  required?: boolean;
  hint?: string;
  children: ReactNode;
}) => (
  <div className="grid min-h-8 grid-cols-field items-start gap-x-2">
    <Label htmlFor={id} variant="muted" className="flex min-h-8 min-w-0 items-center">
      <RowIcon className="size-3.5 shrink-0" aria-hidden />
      <span className="truncate" title={label}>
        {label}
        {required && <span className="text-destructive"> *</span>}
      </span>
    </Label>
    <div className="flex min-w-0 flex-col gap-0.5 text-xs">
      {children}
      {hint && <p className="text-xs text-muted-foreground">{hint}</p>}
    </div>
  </div>
);

/** A yes/no field: the switch as the row's control, its meaning beside it. */
export const SwitchRow = ({
  label,
  icon,
  text,
  hint,
  checked,
  disabled,
  onChange,
}: {
  label: string;
  icon: Icon;
  /** What on means, beside the switch; the label when omitted. */
  text?: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (checked: boolean) => void;
}) => {
  const id = useId();

  return (
    <FormRow id={id} label={label} icon={icon} hint={hint}>
      <span className="flex min-h-8 items-center gap-2">
        <Switch id={id} checked={checked} disabled={disabled} onCheckedChange={onChange} />
        {text && <span className="text-xs text-muted-foreground">{text}</span>}
      </span>
    </FormRow>
  );
};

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
