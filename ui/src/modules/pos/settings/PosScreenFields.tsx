import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  ChoiceSetting,
  FieldGrid,
  NumberSetting,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { PosDiscountFields } from './PosDiscountFields.tsx';
import type { PosValues } from './posDraft.ts';

/** Whether orders go to a kitchen screen, and when. */
const KitchenFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const on = useWatch({ control, name: 'kitchenScreen.isActive' });

  return (
    <>
      <SwitchSetting
        control={control}
        name="kitchenScreen.isActive"
        label={t('pos-kitchen-screen', 'Kitchen screen')}
        description={t('pos-kitchen-screen-hint', 'Orders go to the kitchen before they are done')}
      />
      {on && (
        <>
          <ChoiceSetting
            control={control}
            name="kitchenScreen.showType"
            label={t('pos-kitchen-when', 'An order reaches the kitchen')}
            inherit={t('pos-kitchen-either', 'When ordered or paid')}
            choices={{
              paid: t('pos-kitchen-paid', 'Once paid'),
              click: t('pos-kitchen-click', 'When Order is pressed'),
            }}
          />
          <SwitchSetting
            control={control}
            name="kitchenScreen.isPrint"
            label={t('pos-kitchen-print', 'Print a kitchen ticket')}
          />
        </>
      )}
    </>
  );
};

/** Whether customers see a pick-up screen, and how long numbers stay. */
const WaitingFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const on = useWatch({ control, name: 'waitingScreen.isActive' });

  return (
    <>
      <SwitchSetting
        control={control}
        name="waitingScreen.isActive"
        label={t('pos-waiting-screen', 'Pick-up screen')}
        description={t('pos-waiting-screen-hint', 'Customers see their number when it is ready')}
      />
      {on && (
        <FieldGrid>
          <ChoiceSetting
            control={control}
            name="waitingScreen.type"
            label={t('pos-waiting-keep', 'Ready numbers stay')}
            inherit={t('pos-waiting-until-picked', 'Until picked up')}
            choices={{
              time: t('pos-waiting-minutes', 'For some minutes'),
              count: t('pos-waiting-count', 'The latest few'),
            }}
          />
          <NumberSetting
            control={control}
            name="waitingScreen.value"
            label={t('pos-waiting-value', 'Minutes or count')}
          />
          <TextSetting
            control={control}
            name="waitingScreen.contentUrl"
            blank="undefined"
            label={t('pos-waiting-content', 'Page under the numbers')}
          />
        </FieldGrid>
      )}
    </>
  );
};

/** What cashiers may see, and the till's logo and colour. */
const LookFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();

  return (
    <>
      <SwitchSetting
        control={control}
        name="permissionConfig.cashiers.seeReport"
        label={t('pos-cashier-report', 'Cashiers see the daily report')}
      />
      <FieldGrid>
        <TextSetting
          control={control}
          name="uiOptions.logo"
          blank="undefined"
          label={t('pos-logo', 'Logo address')}
        />
        <TextSetting
          control={control}
          name="uiOptions.receiptIcon"
          blank="undefined"
          label={t('pos-receipt-icon', 'Receipt icon address')}
        />
        <TextSetting
          control={control}
          name="uiOptions.colors.primary"
          blank="undefined"
          label={t('pos-primary-color', 'Main colour')}
        />
      </FieldGrid>
    </>
  );
};

/** The kitchen and pick-up screens the till opens, what cashiers may see, and its look. */
export const PosScreenFields = () => {
  const { t } = useTranslation('sales');

  return (
    <SettingsSection
      title={t('pos-screens', 'Screens')}
      description={t(
        'pos-screens-hint',
        'The kitchen screen shows orders to make; the pick-up screen shows numbers being made and ready.',
      )}
    >
      <KitchenFields />
      <WaitingFields />
      <PosDiscountFields />
      <LookFields />
    </SettingsSection>
  );
};
