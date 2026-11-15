import { useQuery } from '@tanstack/react-query';
import { Input, Select } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormRow } from '~/components/FormSheet.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { MultiPicker } from '~/components/Picker.tsx';
import { isOneOf, TAX_TYPES, useEbarimtLabels } from '@/ebarimt/labels.ts';
import { orpc } from '~/orpc.ts';
import type { RuleDraft } from './ruleDraft.ts';

type Props = { draft: RuleDraft; set: (patch: Partial<RuleDraft>) => void };

/** A VAT rule's tax type and its code. */
const VatFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');
  const labels = useEbarimtLabels();

  return (
    <>
      <FormRow id="rule-tax-type" label={t('tax-type', 'Tax type')} icon={FIELD_ICONS.tax}>
        <Select
          value={draft.taxType}
          onValueChange={(taxType) => isOneOf(TAX_TYPES, taxType) && set({ taxType })}
        >
          <Select.Trigger id="rule-tax-type" className="h-9">
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            {TAX_TYPES.map((type) => (
              <Select.Item key={type} value={type}>
                {labels.taxType[type]}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
      </FormRow>
      <FormRow id="rule-tax-code" label={t('tax-code', 'Tax code')} icon={FIELD_ICONS.number}>
        <Input
          id="rule-tax-code"
          maxLength={50}
          value={draft.taxCode}
          onChange={(event) => set({ taxCode: event.target.value })}
        />
      </FormRow>
    </>
  );
};

/** The rule's kind and the tax it sets, and the stages it is limited to. */
export const RuleTaxFields = ({ draft, set }: Props) => {
  const { t } = useTranslation('sales');
  const configs = useQuery(orpc.ebarimt.stageConfigs.queryOptions());

  return (
    <div className="flex flex-col gap-1">
      <FormRow id="rule-kind" label={t('rule-kind', 'Kind')} icon={FIELD_ICONS.tax}>
        <Select
          value={draft.kind}
          onValueChange={(kind) => set({ kind: kind === 'ctax' ? 'ctax' : 'vat' })}
        >
          <Select.Trigger id="rule-kind" className="h-9">
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            <Select.Item value="vat">{t('rule-vat', 'VAT')}</Select.Item>
            <Select.Item value="ctax">{t('rule-ctax', 'City tax')}</Select.Item>
          </Select.Content>
        </Select>
      </FormRow>
      {draft.kind === 'vat' ? (
        <VatFields draft={draft} set={set} />
      ) : (
        <FormRow
          id="rule-tax-percent"
          label={t('city-tax-percent', 'City tax percent')}
          icon={FIELD_ICONS.percent}
        >
          <Input
            id="rule-tax-percent"
            type="number"
            min={0}
            max={100}
            step="any"
            value={draft.taxPercent}
            onChange={(event) => set({ taxPercent: Number(event.target.value) })}
          />
        </FormRow>
      )}
      <FormRow label={t('rule-stages', 'Only in these stages')} icon={FIELD_ICONS.stage}>
        <MultiPicker
          variant="outline"
          className="w-full"
          label={t('rule-stages', 'Only in these stages')}
          placeholder={t('every-stage', 'Every stage')}
          values={draft.stageIds}
          onChange={(stageIds) => set({ stageIds })}
          options={(configs.data ?? []).map((config) => ({
            value: config.stageId,
            label: `${config.title} (${config.stageName})`,
          }))}
        />
      </FormRow>
    </div>
  );
};
