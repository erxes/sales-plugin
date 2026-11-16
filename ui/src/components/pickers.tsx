import { IconCalendar } from '@tabler/icons-react';
import { DatePicker, Popover, RecordTableInlineCell, toIsoDay, useFormat } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  nameOf,
  useCompanies,
  useCompanySearch,
  useCustomerSearch,
  useCustomers,
  useMemberSearch,
  useMembers,
} from '~/lib/people.ts';
import { type Label, PRIORITIES, type Priority } from '~/lib/types.ts';
import { MemberAvatars } from './MemberAvatar.tsx';
import { MultiPicker, Picker, PickerTrigger } from './Picker.tsx';

type Variant = {
  variant?: 'field' | 'relation' | 'ghost' | 'outline';
  disabled?: boolean;
  className?: string;
  /** What shows with nothing picked; a filter says "Any assignee", a field "Nobody". */
  empty?: string;
};

export const MembersPicker = ({
  value,
  onChange,
  label,
  empty,
  ...rest
}: Variant & { value: string[]; onChange: (ids: string[]) => void; label?: string }) => {
  const { t } = useTranslation('sales');
  const [search, setSearch] = useState('');
  const picked = useMembers(value);
  const found = useMemberSearch(search);

  const options = [
    ...value.flatMap((id) => picked.get(id) ?? []),
    ...(found.data?.data ?? []).filter((member) => !value.includes(member.id)),
  ];

  const current = value.flatMap((id) => picked.get(id) ?? []);

  return (
    <MultiPicker
      {...rest}
      label={label ?? t('assignees', 'Assignees')}
      placeholder={empty ?? t('nobody', 'Nobody')}
      values={value}
      onChange={onChange}
      onSearch={setSearch}
      loading={found.isFetching}
      display={
        current.length ? (
          <>
            <MemberAvatars members={current} />
            {/* A panel row names them, as core's owner field does; a table cell has no room. */}
            {rest.variant === 'field' && (
              <span className="truncate">{current.map(nameOf).join(', ')}</span>
            )}
          </>
        ) : undefined
      }
      options={options.map((member) => ({ value: member.id, label: nameOf(member) }))}
    />
  );
};

/** One team member, or nobody. */
export const MemberSelect = ({
  value,
  onChange,
  label,
  empty,
  ...rest
}: Variant & { value: string | null; onChange: (id: string | null) => void; label: string }) => {
  const { t } = useTranslation('sales');
  const [search, setSearch] = useState('');
  const known = useMembers([value]);
  const found = useMemberSearch(search);
  const current = value ? known.get(value) : undefined;
  const rows = [...(current ? [current] : []), ...(found.data?.data ?? [])];

  return (
    <Picker
      {...rest}
      label={label}
      none={empty ?? t('nobody', 'Nobody')}
      value={value}
      onChange={onChange}
      onSearch={setSearch}
      loading={found.isFetching}
      options={[...new Map(rows.map((row) => [row.id, row])).values()].map((row) => ({
        value: row.id,
        label: nameOf(row),
      }))}
    />
  );
};

export const CustomerPicker = ({
  value,
  onChange,
  label,
  ...rest
}: Variant & {
  value: string | null;
  onChange: (id: string | null) => void;
  /** What the closed control shows instead of the name. */
  display?: ReactNode;
  /** Its name for screen readers, when `display` shows other words. */
  label?: string;
}) => {
  const { t } = useTranslation('sales');
  const [search, setSearch] = useState('');
  const known = useCustomers([value]);
  const found = useCustomerSearch(search);
  const current = value ? known.get(value) : undefined;
  const rows = [...(current ? [current] : []), ...(found.data?.data ?? [])];

  return (
    <Picker
      {...rest}
      label={label ?? t('customer', 'Customer')}
      none={t('no-customer', 'No customer')}
      value={value}
      onChange={onChange}
      onSearch={setSearch}
      loading={found.isFetching}
      options={[...new Map(rows.map((row) => [row.id, row])).values()].map((row) => ({
        value: row.id,
        label: nameOf(row) || row.id,
      }))}
    />
  );
};

export const CompanyPicker = ({
  value,
  onChange,
  label,
  ...rest
}: Variant & {
  value: string | null;
  onChange: (id: string | null) => void;
  /** What the closed control shows instead of the name. */
  display?: ReactNode;
  /** Its name for screen readers, when `display` shows other words. */
  label?: string;
}) => {
  const { t } = useTranslation('sales');
  const [search, setSearch] = useState('');
  const known = useCompanies([value]);
  const found = useCompanySearch(search);
  const current = value ? known.get(value) : undefined;
  const rows = [...(current ? [current] : []), ...(found.data?.data ?? [])];

  return (
    <Picker
      {...rest}
      label={label ?? t('company', 'Company')}
      none={t('no-company', 'No company')}
      value={value}
      onChange={onChange}
      onSearch={setSearch}
      loading={found.isFetching}
      options={[...new Map(rows.map((row) => [row.id, row])).values()].map((row) => ({
        value: row.id,
        label: nameOf(row) || row.id,
      }))}
    />
  );
};

export const LabelsPicker = ({
  labels,
  value,
  onChange,
  empty,
  ...rest
}: Variant & {
  labels: Label[];
  value: string[];
  onChange: (ids: string[]) => void;
  /** What the closed control shows instead of the names. */
  display?: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  return (
    <MultiPicker
      {...rest}
      label={t('labels', 'Labels')}
      placeholder={empty ?? t('no-labels', 'No labels')}
      values={value}
      onChange={onChange}
      options={labels.map((label) => ({
        value: label.id,
        label: label.name,
        icon: (
          <span
            className="size-2.5 rounded-full bg-(--label-color)"
            style={{ '--label-color': label.color }}
          />
        ),
      }))}
    />
  );
};

export const usePriorityLabels = () => {
  const { t } = useTranslation('sales');

  return {
    critical: t('critical', 'Critical'),
    high: t('high', 'High'),
    normal: t('normal', 'Normal'),
    low: t('low', 'Low'),
  } satisfies Record<Priority, string>;
};

const isPriority = (value: string | null): value is Priority =>
  PRIORITIES.some((priority) => priority === value);

export const PriorityPicker = ({
  value,
  onChange,
  empty,
  ...rest
}: Variant & { value: Priority | null; onChange: (priority: Priority | null) => void }) => {
  const { t } = useTranslation('sales');
  const names = usePriorityLabels();

  return (
    <Picker
      {...rest}
      label={t('priority', 'Priority')}
      none={empty ?? t('no-priority', 'No priority')}
      value={value}
      onChange={(next) => onChange(isPriority(next) ? next : null)}
      options={PRIORITIES.map((priority) => ({ value: priority, label: names[priority] }))}
    />
  );
};

/**
 * A day, as core's web edits one: the closed control shows it, a click opens a calendar with a
 * typed `yyyy-MM-dd` box and ✕ to clear. Picking a day saves it and closes.
 */
export const DateField = ({
  value,
  onChange,
  label,
  placeholder,
  ...rest
}: Omit<Variant, 'empty'> & {
  value: Date | null;
  onChange: (date: Date | null) => void;
  /** Names the control for screen readers. */
  label: string;
  placeholder: string;
}) => {
  const format = useFormat();
  const [open, setOpen] = useState(false);
  const day = value ? toIsoDay(value) : null;

  // A panel row opens the calendar over the value and shows an empty day as core's birth date does.
  const Content = rest.variant === 'field' ? RecordTableInlineCell.Content : Popover.Content;

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PickerTrigger label={label} {...rest}>
        {value && <span className="truncate">{format.date(value)}</span>}
        {!value && rest.variant === 'field' && (
          <span className="flex items-center gap-1.5 text-muted-foreground">
            <IconCalendar className="size-3.5" aria-hidden="true" />
            YYYY/MM/DD
          </span>
        )}
        {!value && rest.variant !== 'field' && (
          <span className="truncate text-muted-foreground">{placeholder}</span>
        )}
      </PickerTrigger>
      <Content align="start" variant="flush" className="w-auto">
        <DatePicker
          inline
          value={value ?? undefined}
          defaultMonth={value ?? undefined}
          onChange={(next) => {
            // The typed box commits again as it blurs on close; the first commit already saved.
            if (!open) return;

            const picked = next instanceof Date ? next : null;

            if ((picked ? toIsoDay(picked) : null) !== day) onChange(picked);
            setOpen(false);
          }}
        />
      </Content>
    </Popover>
  );
};
