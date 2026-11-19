import { Form, Input, Label, Select, Switch, Textarea } from 'erxes-ui';
import type { ReactElement, ReactNode } from 'react';
import type {
  Control,
  ControllerRenderProps,
  FieldPath,
  FieldValues,
  PathValue,
} from 'react-hook-form';

type Bound<T extends FieldValues, N extends FieldPath<T>> = {
  control: Control<T>;
  name: N;
  label: ReactNode;
  /** Read by screen readers only: a row of a list whose columns say what each box is. */
  hideLabel?: boolean;
  /** A line under the control on what the field does. */
  description?: string;
  className?: string;
};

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
    render={({ field }) => (
      <Form.Item className={className}>
        {label ? (
          <>
            <Form.Label className={hideLabel ? 'sr-only' : undefined}>{label}</Form.Label>
            {controlInside ? children(field) : <Form.Control>{children(field)}</Form.Control>}
          </>
        ) : (
          children(field)
        )}
        {description && <Form.Description>{description}</Form.Description>}
        <Form.Message />
      </Form.Item>
    )}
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

/** A number box; cleared, it saves `blank` (null by default). */
export const NumberSetting = <T extends FieldValues, N extends FieldPath<T>>({
  blank = 'null',
  min,
  max,
  step,
  placeholder,
  ...bound
}: Bound<T, N> & {
  blank?: Exclude<Blank, 'keep'>;
  min?: number;
  max?: number;
  step?: number | 'any';
  placeholder?: string;
}) => (
  <SettingField {...bound}>
    {(field) => (
      <Input
        type="number"
        name={field.name}
        ref={field.ref}
        onBlur={field.onBlur}
        min={min}
        max={max}
        step={step}
        placeholder={placeholder}
        value={typeof field.value === 'number' ? field.value : ''}
        onChange={(event) =>
          field.onChange(event.target.value === '' ? blankOf(blank) : Number(event.target.value))
        }
      />
    )}
  </SettingField>
);

/**
 * An on/off setting: the switch, its label beside it and a hint under the
 * label. `toggle` maps a value that isn't a boolean (a visibility, a rule
 * that is there or not) to on and off.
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
      <Form.Item>
        <div className="flex items-start gap-3">
          <Form.Control>
            <Switch
              className="mt-0.5"
              checked={toggle ? toggle.isOn(field.value) : field.value === true}
              onCheckedChange={(on) => field.onChange(toggle ? toggle.valueOf(on) : on)}
            />
          </Form.Control>
          <div className="flex flex-col gap-0.5">
            <Form.Label>{label}</Form.Label>
            {description && <Form.Description>{description}</Form.Description>}
            <Form.Message />
          </div>
        </div>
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
}: {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  choices: Record<V, string>;
  inherit?: string;
}) => {
  const values = Object.keys(choices).filter((value): value is V => value in choices);

  return (
    <SettingField control={control} name={name} label={label} controlInside>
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
