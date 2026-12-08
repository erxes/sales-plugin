import { memberQueries } from '@erxes/core-contract/client';
import { useMeId } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  nameOf,
  useCompanies,
  useCompanySearch,
  useCustomerSearch,
  useCustomers,
  meFirst,
  useMemberSearch,
  useMembers,
} from '~/lib/people.ts';
import { type Label, PRIORITIES, type Priority } from '~/lib/types.ts';
import { MemberAvatars } from './MemberAvatar.tsx';
import { MultiPicker, Picker } from './Picker.tsx';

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
  display,
  ...rest
}: Variant & {
  value: string[];
  onChange: (ids: string[]) => void;
  label?: string;
  /** What the closed control shows instead of the members. */
  display?: ReactNode;
}) => {
  const { t } = useTranslation('sales');
  const [search, setSearch] = useState('');
  const picked = useMembers(value);
  const found = useMemberSearch(search);
  const meId = useMeId(memberQueries);

  const options = [
    ...value.flatMap((id) => picked.get(id) ?? []),
    ...meFirst(found.data?.data ?? [], meId).filter((member) => !value.includes(member.id)),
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
        display ??
        (current.length ? (
          <>
            {/*
              A panel row or a form's field names them, as core's owner field does: initials alone
              can't tell two members apart. A table cell has no room.
            */}
            {rest.variant === 'field' || rest.variant === 'outline' ? (
              <>
                <span aria-hidden>
                  <MemberAvatars members={current} />
                </span>
                <span className="truncate">{current.map(nameOf).join(', ')}</span>
              </>
            ) : (
              <MemberAvatars members={current} />
            )}
          </>
        ) : undefined)
      }
      options={options.map((member) => ({ value: member.id, label: nameOf(member) }))}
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
