import { useQuery } from '@tanstack/react-query';
import { Form, Select } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MultiPicker } from '~/components/Picker.tsx';
import {
  FieldGrid,
  NumberSetting,
  SettingField,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { isOneOf, TAX_TYPES, useEbarimtLabels } from '@/ebarimt/labels.ts';
import { orpc } from '~/orpc.ts';
import type { RuleDraft } from './ruleDraft.ts';

/** A VAT rule's tax type and its code. */
const VatFields = () => {
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();
  const { control } = useFormContext<RuleDraft>();

  return (
    <>
      <SettingField
        control={control}
        name="taxType"
        label={t('tax-type', 'Tax type')}
        controlInside
      >
        {(field) => (
          <Select
            value={field.value}
            onValueChange={(taxType) => isOneOf(TAX_TYPES, taxType) && field.onChange(taxType)}
          >
            <Form.Control>
              <Select.Trigger className="h-8">
                <Select.Value />
              </Select.Trigger>
            </Form.Control>
            <Select.Content>
              {TAX_TYPES.map((type) => (
                <Select.Item key={type} value={type}>
                  {labels.taxType[type]}
                </Select.Item>
              ))}
            </Select.Content>
          </Select>
        )}
      </SettingField>
      <TextSetting control={control} name="taxCode" label={t('tax-code', 'Tax code')} />
    </>
  );
};

/** The rule's kind and the tax it sets, and the stages it is limited to. */
export const RuleTaxFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<RuleDraft>();
  const kind = useWatch({ control, name: 'kind' });
  const configs = useQuery(orpc.ebarimt.stageConfigs.queryOptions());

  return (
    <FieldGrid>
      <SettingField control={control} name="kind" label={t('rule-kind', 'Kind')} controlInside>
        {(field) => (
          <Select
            value={field.value}
            onValueChange={(next) => field.onChange(next === 'ctax' ? 'ctax' : 'vat')}
          >
            <Form.Control>
              <Select.Trigger className="h-8">
                <Select.Value />
              </Select.Trigger>
            </Form.Control>
            <Select.Content>
              <Select.Item value="vat">{t('rule-vat', 'VAT')}</Select.Item>
              <Select.Item value="ctax">{t('rule-ctax', 'City tax')}</Select.Item>
            </Select.Content>
          </Select>
        )}
      </SettingField>
      {kind === 'vat' ? (
        <VatFields />
      ) : (
        <NumberSetting
          control={control}
          name="taxPercent"
          label={t('city-tax-percent', 'City tax percent')}
          min={0}
          max={100}
          step="any"
        />
      )}
      <SettingField
        control={control}
        name="stageIds"
        label={t('rule-stages', 'Only in these stages')}
      >
        {(field) => (
          <MultiPicker
            variant="outline"
            className="w-full"
            label={t('rule-stages', 'Only in these stages')}
            placeholder={t('every-stage', 'Every stage')}
            values={field.value}
            onChange={field.onChange}
            options={(configs.data ?? []).map((config) => ({
              value: config.stageId,
              label: `${config.title} (${config.stageName})`,
            }))}
          />
        )}
      </SettingField>
    </FieldGrid>
  );
};
