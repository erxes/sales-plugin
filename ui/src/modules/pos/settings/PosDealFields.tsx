import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ProductSelect } from '~/components/catalogPickers.tsx';
import { MembersPicker } from '~/components/pickers.tsx';
import { FieldGrid, SettingField, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { OptionalStageFields } from '~/components/StagePicker.tsx';
import { PosPapaFields } from '@/papa/PosPapaFields.tsx';
import type { PosValues } from './posDraft.ts';

/** The deal each paid order becomes, if any: its stage and who it is assigned to. */
const SaleDeal = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();

  return (
    <SettingsSection
      title={t('pos-sale-deals', 'Deals from orders')}
      description={t(
        'pos-sale-deals-hint',
        'Each paid order becomes a deal in this stage, with its lines, buyer and cash. Leave it empty for no deals.',
      )}
    >
      <SettingField control={control} name="cardsConfig">
        {(field) => (
          <OptionalStageFields
            none={t('pos-no-deals', 'Make no deal')}
            value={field.value ?? {}}
            onChange={(choice) => field.onChange({ ...field.value, ...choice })}
          />
        )}
      </SettingField>
      <SettingField
        control={control}
        name="cardsConfig.assignedUserIds"
        label={t('assignees', 'Assignees')}
      >
        {(field) => (
          <MembersPicker
            variant="outline"
            className="w-full"
            label={t('assignees', 'Assignees')}
            value={field.value ?? []}
            onChange={field.onChange}
          />
        )}
      </SettingField>
    </SettingsSection>
  );
};

/** What a delivery order adds, and the deal it becomes once done. */
const DeliveryDeal = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();

  return (
    <SettingsSection
      title={t('pos-delivery', 'Delivery')}
      description={t(
        'pos-delivery-hint',
        'A delivery order adds the delivery product, and once done becomes a deal in this stage with where it goes.',
      )}
    >
      <SettingField
        control={control}
        name="deliveryConfig.productId"
        label={t('pos-delivery-product', 'Delivery product')}
      >
        {(field) => (
          <ProductSelect
            className="w-full"
            label={t('pos-delivery-product', 'Delivery product')}
            empty={t('none', 'None')}
            value={field.value ?? null}
            onChange={field.onChange}
          />
        )}
      </SettingField>
      <SettingField control={control} name="deliveryConfig">
        {(field) => (
          <OptionalStageFields
            none={t('pos-no-deals', 'Make no deal')}
            value={field.value ?? {}}
            onChange={(choice) => field.onChange({ ...field.value, ...choice })}
          />
        )}
      </SettingField>
      <FieldGrid>
        <SettingField
          control={control}
          name="deliveryConfig.assignedUserIds"
          label={t('assignees', 'Assignees')}
        >
          {(field) => (
            <MembersPicker
              variant="outline"
              className="w-full"
              label={t('assignees', 'Assignees')}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        </SettingField>
        <SettingField
          control={control}
          name="deliveryConfig.watcherIds"
          label={t('watchers', 'Watchers')}
        >
          {(field) => (
            <MembersPicker
              variant="outline"
              className="w-full"
              label={t('watchers', 'Watchers')}
              value={field.value ?? []}
              onChange={field.onChange}
            />
          )}
        </SettingField>
      </FieldGrid>
      <TextSetting
        control={control}
        name="deliveryConfig.locationFieldId"
        blank="null"
        label={t('pos-delivery-location-field', 'Keep the location in property')}
        description={t(
          'pos-delivery-location-field-hint',
          'The deal property that gets where the order goes, as latitude,longitude.',
        )}
      />
    </SettingsSection>
  );
};

/** The deals a POS's orders become. */
export const PosDealFields = () => (
  <>
    <SaleDeal />
    <DeliveryDeal />
    <PosPapaFields />
  </>
);
