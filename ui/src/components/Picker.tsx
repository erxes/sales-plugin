import {
  Button,
  Combobox,
  Command,
  cn,
  PanelFieldTrigger,
  Popover,
  RecordTableInlineCell,
} from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LockTip } from './LockTip.tsx';

export type PickerOption = {
  value: string;
  label: string;
  icon?: ReactNode;
  /** Why it can't be picked: it shows, greyed, with a lock that says so. */
  locked?: string;
};

type Common = {
  options: PickerOption[];
  /** Names the control for screen readers. */
  label: string;
  placeholder?: string;
  /** Server-side search: options are already filtered by `search`. */
  onSearch?: (search: string) => void;
  loading?: boolean;
  disabled?: boolean;
  /**
   * `field` for a value beside its label in core's side panel (`PanelField`), `ghost` in a
   * table cell or filter, `outline` in forms.
   */
  variant?: 'field' | 'relation' | 'ghost' | 'outline';
  className?: string;
  /** Show only the option's icon; its label stays for screen readers. */
  iconOnly?: boolean;
};

/** The closed control every picker shares: a button that opens its popover. */
export const PickerTrigger = ({
  label,
  disabled,
  variant,
  className,
  children,
}: Pick<Common, 'label' | 'disabled' | 'variant' | 'className'> & { children: ReactNode }) => {
  // In a panel row the label beside it names the value, as core's fields are named.
  // A small muted button after a linked record, as core's contact links have it.
  if (variant === 'relation') {
    return (
      <Popover.Trigger
        render={
          <Button
            variant="ghost"
            size="xs"
            tone="muted"
            data-panel-inline=""
            disabled={disabled}
            aria-label={label}
            className={cn('shrink-0 [&>svg]:size-3.5', className)}
          />
        }
      >
        {children}
      </Popover.Trigger>
    );
  }

  if (variant === 'field') {
    return (
      <PanelFieldTrigger disabled={disabled} className={className}>
        {children}
      </PanelFieldTrigger>
    );
  }

  return (
    <Combobox.Trigger
      disabled={disabled}
      variant={variant === 'ghost' ? 'ghost' : 'outline'}
      className={cn('min-w-0 justify-start', className)}
      hideChevron={variant === 'ghost'}
    >
      {/* The name reads "Assignees: Nobody": the label first, then what the button shows. */}
      <span className="sr-only">{label}: </span>
      {children}
    </Combobox.Trigger>
  );
};

/**
 * The list's popover, named by the picker's label: over the value in a panel row, as core's
 * cells open; else below it.
 */
const PickerContent = ({
  variant,
  label,
  children,
}: {
  variant: Common['variant'];
  label: string;
  children: ReactNode;
}) =>
  variant === 'field' ? (
    <RecordTableInlineCell.Content aria-label={label}>{children}</RecordTableInlineCell.Content>
  ) : (
    <Combobox.Content className="w-64" aria-label={label}>
      {children}
    </Combobox.Content>
  );

const List = ({
  options,
  onSearch,
  loading,
  selected,
  onSelect,
  none,
}: Pick<Common, 'options' | 'onSearch' | 'loading'> & {
  selected: (value: string) => boolean;
  onSelect: (value: string) => void;
  none?: string;
}) => {
  const { t } = useTranslation('sales');

  return (
    <Command shouldFilter={!onSearch}>
      <Command.Input placeholder={t('search', 'Search')} onValueChange={onSearch} focusOnMount />
      <Command.List>
        <Combobox.Empty loading={loading}>{t('no-matches', 'No matches')}</Combobox.Empty>
        {none && (
          <Command.Item value="__none" onSelect={() => onSelect('')}>
            <span className="text-muted-foreground">{none}</span>
            <Combobox.Check checked={selected('')} />
          </Command.Item>
        )}
        {options.map((option) => (
          <Command.Item
            key={option.value}
            value={`${option.label} ${option.value}`}
            disabled={Boolean(option.locked)}
            onSelect={() => onSelect(option.value)}
          >
            {option.icon}
            <span className="truncate">{option.label}</span>
            {/* A locked item ignores the pointer; its lock takes it, so the reason shows. */}
            {option.locked ? (
              <LockTip why={option.locked} className="pointer-events-auto ml-auto" />
            ) : (
              <Combobox.Check checked={selected(option.value)} />
            )}
          </Command.Item>
        ))}
      </Command.List>
    </Command>
  );
};

/**
 * Nothing picked yet. A panel row shows nothing: its `PanelField` placeholder (the field's icon
 * and name) shows through, as on core's records.
 */
const Empty = ({ variant, text }: { variant: Common['variant']; text?: string }) =>
  variant === 'field' ? null : <span className="truncate text-muted-foreground">{text}</span>;

/** One value from a searchable list; `none` offers clearing it. */
export const Picker = ({
  value,
  onChange,
  none,
  display,
  ...common
}: Common & {
  value: string | null | undefined;
  onChange: (value: string | null) => void;
  none?: string;
  /** What the closed control shows, when the option's label isn't enough. */
  display?: ReactNode;
}) => {
  const [open, setOpen] = useState(false);
  const current = common.options.find((option) => option.value === value);

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PickerTrigger {...common}>
        {display ??
          (current ? (
            <>
              {current.icon}
              <span className={common.iconOnly ? 'sr-only' : 'truncate'}>{current.label}</span>
            </>
          ) : (
            <Empty variant={common.variant} text={none ?? common.placeholder} />
          ))}
      </PickerTrigger>
      <PickerContent variant={common.variant} label={common.label}>
        <List
          {...common}
          none={none}
          selected={(candidate) => candidate === (value ?? '')}
          onSelect={(next) => {
            onChange(next || null);
            setOpen(false);
          }}
        />
      </PickerContent>
    </Popover>
  );
};

/** Several values; the list stays open while picking. */
export const MultiPicker = ({
  values,
  onChange,
  display,
  ...common
}: Common & {
  values: string[];
  onChange: (values: string[]) => void;
  display?: ReactNode;
}) => {
  const picked = common.options.filter((option) => values.includes(option.value));

  return (
    <Popover>
      <PickerTrigger {...common}>
        {display ??
          (picked.length ? (
            <span className="truncate">{picked.map((option) => option.label).join(', ')}</span>
          ) : (
            <Empty variant={common.variant} text={common.placeholder} />
          ))}
      </PickerTrigger>
      <PickerContent variant={common.variant} label={common.label}>
        <List
          {...common}
          selected={(candidate) => values.includes(candidate)}
          onSelect={(next) =>
            onChange(
              values.includes(next) ? values.filter((value) => value !== next) : [...values, next],
            )
          }
        />
      </PickerContent>
    </Popover>
  );
};
