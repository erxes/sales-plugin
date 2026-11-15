import { IconPlus, IconTrash } from '@tabler/icons-react';
import { Button, Input, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Field } from '../../components/Field.tsx';
import { ScopeFields } from '../../components/ScopeFields.tsx';
import { TeamSelect } from '../../components/teamPickers.tsx';
import type { PlaceRule } from '../../lib/types.ts';
import { blankPlace, type KeyedRule } from './placesDraft.ts';

type Bound = 'moreThanQuantity' | 'lessThanQuantity' | 'moreThanPrice' | 'lessThanPrice';

type Packages = PlaceRule['packages'];

/** A number the rule compares with; empty is no limit. */
const BoundField = ({
  id,
  label,
  value,
  onChange,
}: {
  id: string;
  label: string;
  value: number | null;
  onChange: (value: number | null) => void;
}) => (
  <Field id={id} label={label}>
    <Input
      id={id}
      type="number"
      min={0}
      value={value ?? ''}
      onChange={(event) =>
        onChange(event.target.value === '' ? null : Math.max(0, Number(event.target.value)))
      }
    />
  </Field>
);

const PackagesSelect = ({
  id,
  value,
  onChange,
}: {
  id: string;
  value: Packages;
  onChange: (packages: Packages) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <Select
      value={value ?? 'any'}
      onValueChange={(next) => onChange(next === 'less' || next === 'at_least' ? next : null)}
    >
      <Select.Trigger id={id} className="h-9">
        <Select.Value />
      </Select.Trigger>
      <Select.Content>
        <Select.Item value="any">{t('packages-any', 'Any quantity')}</Select.Item>
        <Select.Item value="less">{t('packages-less', 'Less than a package')}</Select.Item>
        <Select.Item value="at_least">{t('packages-at-least', 'A package or more')}</Select.Item>
      </Select.Content>
    </Select>
  );
};

/** Where a matching line goes, and what it must match. */
const RuleCard = ({
  id,
  index,
  rule,
  onChange,
  onRemove,
}: {
  id: string;
  index: number;
  rule: PlaceRule;
  onChange: (patch: Partial<PlaceRule>) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');

  const bound = (key: Bound, label: string) => (
    <BoundField
      id={`${id}-${key}`}
      label={label}
      value={rule[key]}
      onChange={(value) => onChange({ [key]: value })}
    />
  );

  return (
    <section className="flex flex-col gap-4 rounded-lg border p-4" aria-label={`#${index + 1}`}>
      <span className="flex items-center gap-2">
        <span className="flex-1 text-sm font-medium">
          {t('place-rule-n', 'Rule {{n}}', { n: index + 1 })}
        </span>
        <Button
          type="button"
          variant="ghost"
          size="icon"
          aria-label={t('remove', 'Remove')}
          onClick={onRemove}
        >
          <IconTrash className="size-4" />
        </Button>
      </span>
      <div className="grid gap-4 sm:grid-cols-2">
        <Field label={t('branch', 'Branch')}>
          <TeamSelect
            kind="branch"
            variant="outline"
            className="w-full"
            value={rule.branchId}
            onChange={(branchId) => onChange({ branchId })}
          />
        </Field>
        <Field label={t('department', 'Department')}>
          <TeamSelect
            kind="department"
            variant="outline"
            className="w-full"
            value={rule.departmentId}
            onChange={(departmentId) => onChange({ departmentId })}
          />
        </Field>
      </div>
      <ScopeFields value={rule} onChange={onChange} />
      <div className="grid gap-4 sm:grid-cols-2">
        {bound('moreThanQuantity', t('quantity-above', 'Quantity above'))}
        {bound('lessThanQuantity', t('quantity-below', 'Quantity below'))}
        {bound('moreThanPrice', t('price-above', 'Unit price above'))}
        {bound('lessThanPrice', t('price-below', 'Unit price below'))}
        <Field id={`${id}-packages`} label={t('packages', 'Packages')}>
          <PackagesSelect
            id={`${id}-packages`}
            value={rule.packages}
            onChange={(packages) => onChange({ packages })}
          />
        </Field>
      </div>
    </section>
  );
};

/** The stage's place rules; the last rule a line matches decides its branch and department. */
export const PlaceRules = ({
  value,
  onChange,
}: {
  value: KeyedRule[];
  onChange: (rules: KeyedRule[]) => void;
}) => {
  const { t } = useTranslation('sales');

  const patch = (key: string, change: Partial<PlaceRule>) =>
    onChange(
      value.map((each) => (each.key === key ? { key, rule: { ...each.rule, ...change } } : each)),
    );

  return (
    <section className="flex flex-col gap-3" aria-labelledby="places-rules">
      <h3 id="places-rules" className="text-sm font-semibold">
        {t('place-rules', 'Places')}
      </h3>
      <p className="text-xs text-muted-foreground">
        {t(
          'place-rules-hint',
          'Each line gets the branch and department of the last rule it matches. A rule needs a branch or a department.',
        )}
      </p>
      {value.map(({ key, rule }, index) => (
        <RuleCard
          key={key}
          id={`place-${key}`}
          index={index}
          rule={rule}
          onChange={(change) => patch(key, change)}
          onRemove={() => onChange(value.filter((each) => each.key !== key))}
        />
      ))}
      <span>
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => onChange([...value, blankPlace()])}
        >
          <IconPlus className="size-4" />
          {t('add-place-rule', 'Add rule')}
        </Button>
      </span>
    </section>
  );
};
