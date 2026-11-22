import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import {
  amountStep,
  ChoiceboxGroup,
  Form,
  fromAmountInput,
  Input,
  Select,
  toAmountInput,
} from 'erxes-ui';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';
import { MultiPicker } from '~/components/Picker.tsx';
import { SettingField } from '~/components/SettingsFields.tsx';
import { useState } from 'react';
import {
  nameOf,
  useCompanies,
  useCompanySearch,
  useCustomerSearch,
  useCustomers,
  useOrgCurrency,
} from '~/lib/people.ts';
import { isOneOf } from '@/ebarimt/labels.ts';

const STALE = 5 * 60_000;

/** One of a fixed list of values, as a select. */
export const ChoiceSetting = <T extends FieldValues, V extends string>({
  control,
  name,
  label,
  values,
  labels,
}: {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
  values: readonly V[];
  labels: { [K in V]: string };
}) => (
  <SettingField control={control} name={name} label={label} controlInside>
    {(field) => (
      <Select
        value={field.value}
        onValueChange={(next) => isOneOf(values, next) && field.onChange(next)}
      >
        <Form.Control>
          <Select.Trigger className="h-8">
            <Select.Value />
          </Select.Trigger>
        </Form.Control>
        <Select.Content>
          {values.map((value) => (
            <Select.Item key={value} value={value}>
              {labels[value]}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    )}
  </SettingField>
);

/**
 * One of a few values as tiles, each with a line on what it does; `locked` greys out the ones
 * that can't be picked now.
 */
export const ChoiceTiles = <V extends string>({
  value,
  onChange,
  values,
  labels,
  hints,
  locked,
}: {
  value: V;
  onChange: (value: V) => void;
  values: readonly V[];
  labels: { [K in V]: string };
  hints: { [K in V]: string };
  locked?: (value: V) => boolean;
}) => (
  <ChoiceboxGroup
    value={value}
    onValueChange={(next) => isOneOf(values, next) && onChange(next)}
    className="grid grid-cols-1 sm:grid-cols-2"
  >
    {values.map((each) => (
      <ChoiceboxGroup.Item key={each} value={each} disabled={locked?.(each)}>
        {labels[each]}
        <span className="block text-xs font-normal text-muted-foreground">{hints[each]}</span>
      </ChoiceboxGroup.Item>
    ))}
  </ChoiceboxGroup>
);

/** An amount typed in whole units of the organisation's currency and kept in the smallest unit. */
export const MoneyInput = ({
  value,
  onChange,
  label,
  className,
}: {
  value: number;
  onChange: (value: number) => void;
  label?: string;
  className?: string;
}) => {
  const currency = useOrgCurrency() ?? 'MNT';

  return (
    <Input
      type="number"
      min={0}
      step={amountStep(currency)}
      aria-label={label}
      className={className}
      value={toAmountInput(value, currency)}
      onChange={(event) => onChange(fromAmountInput(event.target.value, currency))}
    />
  );
};

type ManyProps = {
  value: string[];
  onChange: (ids: string[]) => void;
  label: string;
  empty: string;
};

/** Core's tags of customers, companies or products. */
export const TagsPicker = ({
  type,
  value,
  onChange,
  label,
  empty,
}: ManyProps & { type: 'customer' | 'company' | 'product' }) => {
  const tags = useQuery({ ...core.tags.list.queryOptions({ input: { type } }), staleTime: STALE });

  return (
    <MultiPicker
      variant="outline"
      className="w-full"
      label={label}
      placeholder={empty}
      values={value}
      onChange={onChange}
      loading={tags.isPending}
      options={(tags.data?.data ?? []).map((tag) => ({ value: tag.id, label: tag.name }))}
    />
  );
};

/** Core's shared views of customers, companies or products: the old segments. */
export const ViewsPicker = ({
  recordType,
  value,
  onChange,
  label,
  empty,
}: ManyProps & { recordType: 'customer' | 'company' | 'product' }) => {
  const views = useQuery({
    ...core.views.list.queryOptions({ input: { recordType } }),
    staleTime: STALE,
  });

  // Pricing reads a view as the organisation, so only shared ones hold.
  const shared = (views.data?.data ?? []).filter((view) => view.shared || value.includes(view.id));

  return (
    <MultiPicker
      variant="outline"
      className="w-full"
      label={label}
      placeholder={empty}
      values={value}
      onChange={onChange}
      loading={views.isPending}
      options={shared.map((view) => ({ value: view.id, label: view.name }))}
    />
  );
};

/** Several customers or companies of core. */
export const ContactsPicker = ({
  kind,
  value,
  onChange,
  label,
  empty,
}: ManyProps & { kind: 'customer' | 'company' }) => {
  const [search, setSearch] = useState('');
  const customers = useCustomers(kind === 'customer' ? value : []);
  const companies = useCompanies(kind === 'company' ? value : []);
  const foundCustomers = useCustomerSearch(kind === 'customer' ? search : '');
  const foundCompanies = useCompanySearch(kind === 'company' ? search : '');
  const known = kind === 'customer' ? customers : companies;
  const found = kind === 'customer' ? foundCustomers : foundCompanies;

  const rows = [
    ...value.flatMap((id) => known.get(id) ?? []),
    ...(found.data?.data ?? []).filter((row) => !value.includes(row.id)),
  ];

  return (
    <MultiPicker
      variant="outline"
      className="w-full"
      label={label}
      placeholder={empty}
      values={value}
      onChange={onChange}
      onSearch={setSearch}
      loading={found.isFetching}
      options={rows.map((row) => ({ value: row.id, label: nameOf(row) || row.id }))}
    />
  );
};
