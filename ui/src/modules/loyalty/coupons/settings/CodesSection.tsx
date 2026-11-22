import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { MultiPicker } from '~/components/Picker.tsx';
import {
  FieldGrid,
  NumberSetting,
  SettingField,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { CHAR_SETS } from '@/loyalty/coupons/labels.ts';
import type { CampaignDraft } from './campaignDraft.ts';

/** How generated codes look: how many, how long, their characters and pattern. */
const GeneratedCodeFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();

  return (
    <>
      <FieldGrid columns={3}>
        <NumberSetting
          control={control}
          name="size"
          label={t('number-of-codes', 'Number of codes')}
          min={1}
        />
        <NumberSetting
          control={control}
          name="codeLength"
          label={t('code-length', 'Code length')}
          min={1}
        />
        <SettingField control={control} name="charSet" label={t('character-set', 'Characters')}>
          {(field) => (
            <MultiPicker
              variant="outline"
              className="w-full"
              label={t('character-set', 'Characters')}
              options={CHAR_SETS.map((value) => ({ value, label: value }))}
              values={field.value}
              onChange={(values) => field.onChange(CHAR_SETS.filter((set) => values.includes(set)))}
            />
          )}
        </SettingField>
      </FieldGrid>
      <FieldGrid columns={3}>
        <TextSetting control={control} name="prefix" label={t('prefix', 'Prefix')} />
        <TextSetting control={control} name="postfix" label={t('postfix', 'Postfix')} />
        <TextSetting
          control={control}
          name="pattern"
          label={t('pattern', 'Pattern')}
          description={t('pattern-hint', '# for each generated character, such as ###-###.')}
        />
      </FieldGrid>
    </>
  );
};

export const CodesSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<CampaignDraft>();
  const oneCode = useWatch({ control, name: 'oneCode' });

  return (
    <SettingsSection
      title={t('codes', 'Codes')}
      description={t(
        'coupon-codes-hint',
        'The codes “Generate codes” makes on the coupons page, and how often each works.',
      )}
    >
      <SwitchSetting
        control={control}
        name="oneCode"
        label={t('one-code', 'One code for everyone')}
        description={t(
          'one-code-hint',
          'A code you choose, such as SPRING24, instead of generated ones.',
        )}
      />
      {oneCode ? (
        <TextSetting control={control} name="staticCode" label={t('code', 'Code')} />
      ) : (
        <GeneratedCodeFields />
      )}
      <FieldGrid>
        <NumberSetting
          control={control}
          name="usageLimit"
          label={t('coupon-usage-limit', 'Usage limit')}
          description={t('usage-limit-hint', 'How many sales one code works on.')}
          min={1}
        />
        <NumberSetting
          control={control}
          name="redemptionLimitPerUser"
          label={t('coupon-per-customer', 'Per customer')}
          description={t(
            'per-customer-hint',
            'How often one customer may use a code. Empty: no limit.',
          )}
          min={1}
        />
      </FieldGrid>
    </SettingsSection>
  );
};
