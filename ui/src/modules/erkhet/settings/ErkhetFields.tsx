import { useQuery } from '@tanstack/react-query';
import { Form, Select } from 'erxes-ui';
import type { Control, FieldPath, FieldValues } from 'react-hook-form';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MultiPicker } from '~/components/Picker.tsx';
import { FieldGrid, PlainField, SettingField } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { PayField } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { PAY_FIELDS, useErkhetLabels } from '@/erkhet/labels.ts';

const INHERIT = 'inherit';

/** One of a fixed set of values; `inherit` offers leaving it to the General settings (null). */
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

/** On, off, or as the General settings say (null). */
const InheritedSwitch = <T extends FieldValues>({
  control,
  name,
  label,
}: {
  control: Control<T>;
  name: FieldPath<T>;
  label: string;
}) => {
  const { t } = useTranslation('sales');

  return (
    <SettingField control={control} name={name} label={label} controlInside>
      {(field) => (
        <Select
          value={field.value === true ? 'on' : field.value === false ? 'off' : INHERIT}
          onValueChange={(next) => field.onChange(next === INHERIT ? null : next === 'on')}
        >
          <Form.Control>
            <Select.Trigger className="h-8">
              <Select.Value />
            </Select.Trigger>
          </Form.Control>
          <Select.Content>
            <Select.Item value={INHERIT}>{t('as-general', 'As in General')}</Select.Item>
            <Select.Item value="on">{t('yes', 'Yes')}</Select.Item>
            <Select.Item value="off">{t('no', 'No')}</Select.Item>
          </Select.Content>
        </Select>
      )}
    </SettingField>
  );
};

/** The eBarimt tax rules whose products this sends with their tax. */
const RulesSetting = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<{ ruleIds: string[] }>();
  const rules = useQuery(orpc.ebarimtRules.list.queryOptions());
  const options = (rules.data ?? []).map((rule) => ({ value: rule.id, label: rule.title }));

  return (
    <SettingField
      control={control}
      name="ruleIds"
      label={t('erkhet-tax-rules', 'Tax rules')}
      description={t(
        'erkhet-tax-rules-hint',
        "Products these eBarimt rules cover go with the rule's tax.",
      )}
    >
      {(field) => (
        <MultiPicker
          variant="outline"
          className="w-full"
          label={t('erkhet-tax-rules', 'Tax rules')}
          placeholder={t('no-tax-rules', 'None')}
          loading={rules.isPending}
          options={options}
          values={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

type Payments = { payFields: Record<string, PayField>; defaultPay?: PayField | null };

const BY_DEFAULT = 'default';

/** Which Erkhet field each payment type fills; the rest, and what is unpaid, go to `defaultPay`. */
const PayFieldsSection = ({
  types,
  inheritDefault,
}: {
  types: { type: string; title: string }[];
  /** Offer leaving the default to the General settings. */
  inheritDefault?: boolean;
}) => {
  const { t } = useTranslation('sales');
  const labels = useErkhetLabels();
  const { control, setValue } = useFormContext<Payments>();
  const payFields = useWatch({ control, name: 'payFields' });

  return (
    <SettingsSection
      title={t('payment-types', 'Payment types')}
      description={t(
        'erkhet-pay-hint',
        'Which Erkhet field each payment fills. The rest, and what is unpaid, go to the default.',
      )}
    >
      <FieldGrid>
        <ChoiceSetting
          control={control}
          name="defaultPay"
          label={t('erkhet-default-pay', 'Default')}
          choices={labels.payField}
          inherit={inheritDefault ? t('as-general', 'As in General') : undefined}
        />
        {types.map((payment) => (
          <PlainField key={payment.type} label={payment.title}>
            <Select
              value={payFields[payment.type] ?? BY_DEFAULT}
              onValueChange={(next) => {
                const { [payment.type]: _dropped, ...rest } = payFields;
                const field = PAY_FIELDS.find((each) => each === next);

                setValue('payFields', field ? { ...rest, [payment.type]: field } : rest, {
                  shouldDirty: true,
                });
              }}
            >
              <Select.Trigger
                className="h-8"
                aria-label={t('erkhet-pay-of', 'Erkhet field for {{name}}', {
                  name: payment.title,
                })}
              >
                <Select.Value />
              </Select.Trigger>
              <Select.Content>
                <Select.Item value={BY_DEFAULT}>{t('pay-by-type', 'By type')}</Select.Item>
                {PAY_FIELDS.map((field) => (
                  <Select.Item key={field} value={field}>
                    {labels.payField[field]}
                  </Select.Item>
                ))}
              </Select.Content>
            </Select>
          </PlainField>
        ))}
      </FieldGrid>
    </SettingsSection>
  );
};

type Taxes = { hasVat: boolean | null; hasCityTax: boolean | null; ruleIds: string[] };

/** A POS's or stage's taxes and payment fields; left empty, each keeps the General settings. */
export const OverrideSections = ({ types }: { types: { type: string; title: string }[] }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Taxes>();

  return (
    <>
      <SettingsSection
        title={t('taxes', 'Taxes')}
        description={t('stage-overrides-hint', 'Left empty, a field keeps the General settings.')}
      >
        <FieldGrid>
          <InheritedSwitch control={control} name="hasVat" label={t('has-vat', 'VAT')} />
          <InheritedSwitch
            control={control}
            name="hasCityTax"
            label={t('has-city-tax', 'City tax')}
          />
        </FieldGrid>
        <RulesSetting />
      </SettingsSection>
      <PayFieldsSection types={types} inheritDefault />
    </>
  );
};
