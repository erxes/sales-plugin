import { DateField, Form, Input, InputGroup, Label, Select, Switch, Textarea } from 'erxes-ui';
import type { ReactElement, ReactNode } from 'react';
import type {
  Control,
  ControllerRenderProps,
  FieldPath,
  FieldPathByValue,
  FieldValues,
  PathValue,
} from 'react-hook-form';
import { endOfIsoDay, fromIsoDay, isoDayOf } from '~/lib/format.ts';

type Bound<T extends FieldValues, N extends FieldPath<T>> = {
  control: Control<T>;
  name: N;
  label: ReactNode;
  /** Read by screen readers only: a row of a list whose columns say what each box is. */
  hideLabel?: boolean;
  /** A line under the control on what the field does, or what to do before it can. */
  description?: ReactNode;
  className?: string;
  /**
   * Laid as a row, as core's Settings › Notifications lays a setting: the label and its hint on
   * the left, the control on the right. For a choice or a short number whose label reads as a
   * sentence; rows go together in `SettingRows`.
   */
  row?: boolean;
};

/** Settings laid as rows, one under another with a line between, as core's notifications. */
export const SettingRows = ({ children }: { children: ReactNode }) => (
  <div className="flex flex-col divide-y [&>*]:py-3 [&>*:first-child]:pt-0 [&>*:last-child]:pb-0">
    {children}
  </div>
);

/**
 * One field of a settings form: its label above the control, its hint and its
 * error under it. `children` draws the control from the field's value.
 */
export const SettingField = <T extends FieldValues, N extends FieldPath<T>>({
  control,
  name,
  label,
  hideLabel,
  description,
  className,
  row,
  controlInside,
  children,
}: Omit<Bound<T, N>, 'label'> & {
  /** None for a group of controls that label themselves, such as a rule's products. */
  label?: ReactNode;
  /**
   * `children` put `Form.Control` on the element the label names themselves: a
   * `Select`'s trigger (its root passes the id to a hidden input), or a box with
   * a button beside it.
   */
  controlInside?: boolean;
  children: (field: ControllerRenderProps<T, N>) => ReactElement;
}) => (
  <Form.Field
    control={control}
    name={name}
    render={({ field }) => {
      const input = controlInside ? (
        children(field)
      ) : (
        <Form.Control>{children(field)}</Form.Control>
      );

      if (row && label) {
        return (
          <Form.Item orientation="horizontal" className={className}>
            <div className="flex min-w-0 flex-1 flex-col gap-1">
              <Form.Label variant="plain">{label}</Form.Label>
              {description && <Form.Description>{description}</Form.Description>}
              <Form.Message />
            </div>
            <div className="ml-4 w-40 shrink-0 sm:w-60">{input}</div>
          </Form.Item>
        );
      }

      return (
        <Form.Item className={className}>
          {label ? (
            <>
              <Form.Label className={hideLabel ? 'sr-only' : undefined}>{label}</Form.Label>
              {input}
            </>
          ) : (
            children(field)
          )}
          {description && <Form.Description>{description}</Form.Description>}
          <Form.Message />
        </Form.Item>
      );
    }}
  />
);

/** What a cleared text or number box saves: null, nothing (`undefined`), or as typed. */
type Blank = 'null' | 'undefined' | 'keep';

const blankOf = (blank: Blank) => (blank === 'null' ? null : undefined);

/** A text box; `multiline` makes it a text area. */
export const TextSetting = <T extends FieldValues, N extends FieldPath<T>>({
  blank = 'keep',
  type,
  placeholder,
  multiline,
  ...bound
}: Bound<T, N> & {
  blank?: Blank;
  type?: 'text' | 'url' | 'password';
  placeholder?: string;
  multiline?: boolean;
}) => (
  <SettingField {...bound}>
    {(field) => {
      const props = {
        name: field.name,
        ref: field.ref,
        onBlur: field.onBlur,
        placeholder,
        value: typeof field.value === 'string' ? field.value : '',
        onChange: (event: { target: { value: string } }) =>
          field.onChange(
            event.target.value === '' && blank !== 'keep' ? blankOf(blank) : event.target.value,
          ),
      };

      return multiline ? (
        <Textarea rows={3} {...props} />
      ) : (
        <Input
          type={type}
          autoComplete={type === 'password' ? 'new-password' : undefined}
          {...props}
        />
      );
    }}
  </SettingField>
);

/** A number box, with its unit after it ("points", "%"); cleared, it saves `blank` (null). */
export const NumberSetting = <T extends FieldValues, N extends FieldPath<T>>({
  blank = 'null',
  min,
  max,
  step,
  placeholder,
  unit,
  ...bound
}: Bound<T, N> & {
  blank?: Exclude<Blank, 'keep'>;
  min?: number;
  max?: number;
  step?: number | 'any';
  placeholder?: string;
  unit?: string;
}) => (
  <SettingField {...bound} controlInside={Boolean(unit)}>
    {(field) => {
      const props = {
        type: 'number',
        name: field.name,
        ref: field.ref,
        onBlur: field.onBlur,
        min,
        max,
        step,
        placeholder,
        value: typeof field.value === 'number' ? field.value : '',
        onChange: (event: { target: { value: string } }) =>
          field.onChange(event.target.value === '' ? blankOf(blank) : Number(event.target.value)),
      };

      return unit ? (
        <InputGroup>
          <Form.Control>
            <InputGroup.Input {...props} />
          </Form.Control>
          <InputGroup.Addon align="end">
            <span className="text-xs text-muted-foreground">{unit}</span>
          </InputGroup.Addon>
        </InputGroup>
      ) : (
        <Input {...props} />
      );
    }}
  </SettingField>
);

/** The day a date field holds, as `DateField` shows it. */
const dayOf = (value: unknown) => isoDayOf(value instanceof Date ? value : null);

/**
 * A day picked from a calendar, saved as that day's local midnight, or with `last` as the end of
 * that day, for a last day that works all of it; cleared, it saves null.
 */
export const DaySetting = <T extends FieldValues, N extends FieldPathByValue<T, Date | null>>({
  label,
  placeholder = label,
  last = false,
  ...bound
}: Omit<Bound<T, N>, 'label'> & { label: string; placeholder?: string; last?: boolean }) => (
  <SettingField {...bound} label={label}>
    {(field) => (
      <DateField
        aria-label={label}
        placeholder={placeholder}
        value={dayOf(field.value)}
        onSave={(day) => field.onChange(last ? endOfIsoDay(day) : fromIsoDay(day))}
      />
    )}
  </SettingField>
);

/**
 * An on/off setting as core's Settings › Notifications has one: its label and a hint under it on
 * the left, the switch on the right. `toggle` maps a value that isn't a boolean (a visibility, a
 * rule that is there or not) to on and off.
 */
export const SwitchSetting = <T extends FieldValues, N extends FieldPath<T>>({
  control,
  name,
  label,
  description,
  toggle,
}: Bound<T, N> & {
  toggle?: { isOn: (value: PathValue<T, N>) => boolean; valueOf: (on: boolean) => PathValue<T, N> };
}) => (
  <Form.Field
    control={control}
    name={name}
    render={({ field }) => (
      <Form.Item orientation="horizontal">
        <div className="mr-4 flex min-w-0 flex-1 flex-col gap-1">
          <Form.Label variant="plain">{label}</Form.Label>
          {description && <Form.Description>{description}</Form.Description>}
          <Form.Message />
        </div>
        <Form.Control>
          <Switch
            checked={toggle ? toggle.isOn(field.value) : field.value === true}
            onCheckedChange={(on) => field.onChange(toggle ? toggle.valueOf(on) : on)}
          />
        </Form.Control>
      </Form.Item>
    )}
  />
);

/** Fields side by side on a wide screen, one under another on a phone. */
export const FieldGrid = ({ columns = 2, children }: { columns?: 2 | 3; children: ReactNode }) => (
  <div
    className={
      columns === 3
        ? 'grid grid-cols-1 gap-4 sm:grid-cols-3'
        : 'grid grid-cols-1 gap-4 sm:grid-cols-2'
    }
  >
    {children}
  </div>
);

/**
 * A label above a control that reports its own value, such as one picker of a
 * rule's products; the form binds the whole group as one field.
 */
export const PlainField = ({
  label,
  description,
  children,
}: {
  label: string;
  description?: string;
  children: ReactNode;
}) => (
  <div className="flex min-w-0 flex-col gap-1.5">
    <Label>{label}</Label>
    {children}
    {description && <p className="text-xs text-accent-foreground">{description}</p>}
  </div>
);

/** What a choice saves as null: left to a broader setting. */
const INHERIT = 'inherit';

/** One of a fixed set of values; `inherit` names leaving it to a broader setting (null). */
export const ChoiceSetting = <T extends FieldValues, V extends string>({
  control,
  name,
  label,
  choices,
  inherit,
  description,
  row,
}: {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  choices: Record<V, string>;
  inherit?: string;
  /** A line under the control on what the field does. */
  description?: string;
  /** Label and hint on the left, the choice on the right (`SettingField`'s `row`). */
  row?: boolean;
}) => {
  const values = Object.keys(choices).filter((value): value is V => value in choices);

  return (
    <SettingField
      control={control}
      name={name}
      label={label}
      description={description}
      row={row}
      controlInside
    >
      {(field) => (
        <Select
          value={typeof field.value === 'string' ? field.value : INHERIT}
          onValueChange={(next) => field.onChange(values.find((value) => value === next) ?? null)}
        >
          <Form.Control>
            <Select.Trigger className="h-8">
              <Select.Value />
            </Select.Trigger>
          </Form.Control>
          <Select.Content>
            {inherit && <Select.Item value={INHERIT}>{inherit}</Select.Item>}
            {values.map((value) => (
              <Select.Item key={value} value={value}>
                {choices[value]}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      )}
    </SettingField>
  );
};
