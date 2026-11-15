import { Combobox, Command, cn, Popover } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';

type PickerOption = { value: string; label: string; icon?: ReactNode };

type Common = {
  options: PickerOption[];
  /** Names the control for screen readers. */
  label: string;
  placeholder?: string;
  /** Server-side search: options are already filtered by `search`. */
  onSearch?: (search: string) => void;
  loading?: boolean;
  disabled?: boolean;
  /** `ghost` for a property row, `outline` in forms. */
  variant?: 'ghost' | 'outline';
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
}: Pick<Common, 'label' | 'disabled' | 'variant' | 'className'> & { children: ReactNode }) => (
  <Combobox.Trigger
    disabled={disabled}
    variant={variant === 'ghost' ? 'ghost' : 'outline'}
    className={cn('h-8 min-w-0 justify-start', className)}
    hideChevron={variant === 'ghost'}
  >
    {/* The name reads "Assignees: Nobody": the label first, then what the button shows. */}
    <span className="sr-only">{label}: </span>
    {children}
  </Combobox.Trigger>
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
            onSelect={() => onSelect(option.value)}
          >
            {option.icon}
            <span className="truncate">{option.label}</span>
            <Combobox.Check checked={selected(option.value)} />
          </Command.Item>
        ))}
      </Command.List>
    </Command>
  );
};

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
            <span className="truncate text-muted-foreground">{none ?? common.placeholder}</span>
          ))}
      </PickerTrigger>
      <Combobox.Content className="w-64">
        <List
          {...common}
          none={none}
          selected={(candidate) => candidate === (value ?? '')}
          onSelect={(next) => {
            onChange(next || null);
            setOpen(false);
          }}
        />
      </Combobox.Content>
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
            <span className="truncate text-muted-foreground">{common.placeholder}</span>
          ))}
      </PickerTrigger>
      <Combobox.Content className="w-64">
        <List
          {...common}
          selected={(candidate) => values.includes(candidate)}
          onSelect={(next) =>
            onChange(
              values.includes(next) ? values.filter((value) => value !== next) : [...values, next],
            )
          }
        />
      </Combobox.Content>
    </Popover>
  );
};
