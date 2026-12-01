import {
  IconFlask,
  IconLayoutKanban,
  IconMapPin,
  IconPackages,
  IconPrinter,
} from '@tabler/icons-react';
import type { UseFormReturn } from 'react-hook-form';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import { SettingField, SwitchSetting } from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import type { SettingsTab } from '~/components/SettingsTabs.tsx';
import { StagePicker } from '~/components/StagePicker.tsx';
import { PackageField } from './PackageField.tsx';
import { PlaceRules } from './PlaceRules.tsx';
import { blankPrint, blankScope, type PLACE_FIELD_TABS, type PlacesDraft } from './placesDraft.ts';
import { PrintFields } from './PrintFields.tsx';
import { TryPlaces } from './TryPlaces.tsx';

type PlaceTab = (typeof PLACE_FIELD_TABS)[keyof PlacesDraft];

const StageSection = () => {
  const { t } = useTranslation('sales');

  return (
    <SettingsSection
      title={t('stage', 'Stage')}
      description={t(
        'places-stage-hint',
        'Deals entering this stage have their lines split, placed and printed as the next tabs say.',
      )}
    >
      <StagePicker />
    </SettingsSection>
  );
};

/** The package size, and splitting whole packages from loose units by it. */
const PackagesSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const split = useWatch({ control, name: 'split' });

  return (
    <SettingsSection
      title={t('packages', 'Packages')}
      description={t(
        'packages-hint',
        'Whole packages and loose units of a line can go apart, and rules can tell them apart.',
      )}
    >
      <PackageField />
      <SwitchSetting
        control={control}
        name="split"
        label={t('split-packages', 'Split whole packages from loose units')}
        description={t(
          'split-packages-hint',
          '30 of a 12-pack become a line of 24 and a line of 6, for the products below.',
        )}
        toggle={{ isOn: Boolean, valueOf: (on) => (on ? blankScope : null) }}
      />
      {split && (
        <SettingField control={control} name="split">
          {(field) => (
            <ScopeFields
              value={field.value ?? blankScope}
              onChange={(patch) => field.onChange({ ...blankScope, ...field.value, ...patch })}
            />
          )}
        </SettingField>
      )}
    </SettingsSection>
  );
};

const PrintSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const print = useWatch({ control, name: 'print' });

  return (
    <SettingsSection
      title={t('slips', 'Slips')}
      description={t('slips-hint', 'Slips printed for the people who prepare the lines.')}
    >
      <SwitchSetting
        control={control}
        name="print"
        label={t('print-slips-in-stage', 'Print slips for deals in this stage')}
        description={t(
          'print-slips-hint',
          "A deal's Products & services tab shows its slips, ready to print, while it is in the stage.",
        )}
        toggle={{ isOn: Boolean, valueOf: (on) => (on ? blankPrint : null) }}
      />
      {print && <PrintFields />}
    </SettingsSection>
  );
};

/** The stage's tabs in the order it is set up, then trying it, which acts at once. */
export const usePlaceTabs = (form: UseFormReturn<PlacesDraft>) => {
  const { t } = useTranslation('sales');

  const tabs: [SettingsTab<PlaceTab>, ...SettingsTab<PlaceTab>[]] = [
    {
      value: 'stage',
      label: t('stage', 'Stage'),
      icon: IconLayoutKanban,
      content: <StageSection />,
    },
    {
      value: 'packages',
      label: t('packages', 'Packages'),
      icon: IconPackages,
      content: <PackagesSection />,
    },
    {
      value: 'places',
      label: t('place-rules', 'Places'),
      icon: IconMapPin,
      content: <PlaceRules />,
    },
    { value: 'slips', label: t('slips', 'Slips'), icon: IconPrinter, content: <PrintSection /> },
  ];

  const actions: SettingsTab<'try'>[] = [
    {
      value: 'try',
      label: t('try-it', 'Try it'),
      icon: IconFlask,
      content: <TryPlaces form={form} />,
    },
  ];

  return { tabs, actions };
};
