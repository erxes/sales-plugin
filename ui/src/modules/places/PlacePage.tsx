import { IconPackages } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { ScopeFields } from '~/components/ScopeFields.tsx';
import {
  FieldGrid,
  SettingField,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsForm, SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
import { StagePicker } from '~/components/StagePicker.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { StagePlaces } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { PlaceRules } from './PlaceRules.tsx';
import {
  blankPrint,
  blankScope,
  type PlacesDraft,
  placesDraftOf,
  placesInputOf,
} from './placesDraft.ts';
import { PrintFields } from './PrintFields.tsx';

/** Splitting whole packages from loose units, by the product's package size field. */
const SplitSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();
  const split = useWatch({ control, name: 'split' });

  return (
    <SettingsSection
      title={t('packages', 'Packages')}
      description={t('packages-hint', 'Whole packages and loose units of a line can go apart.')}
    >
      <FieldGrid>
        <TextSetting
          control={control}
          name="packageField"
          label={t('package-field', 'Package size field')}
          description={t(
            'package-field-hint',
            'The key of the product field that holds how many units make a package, such as 12 for a 12-pack.',
          )}
        />
      </FieldGrid>
      <SwitchSetting
        control={control}
        name="split"
        label={t('split-packages', 'Split whole packages from loose units')}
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
        toggle={{ isOn: Boolean, valueOf: (on) => (on ? blankPrint : null) }}
      />
      {print && <PrintFields />}
    </SettingsSection>
  );
};

const PlaceForm = ({ config, canChange }: { config?: StagePlaces; canChange: boolean }) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();

  const form = useForm<PlacesDraft>({
    defaultValues: placesDraftOf(config),
    resolver: checkWith(
      z.object({ stageId: z.string().min(1, t('stage-needed', 'Pick a stage')) }),
    ),
  });

  const save = useMutation({
    ...useMutationHandlers([orpc.places.key()], () => void navigate(paths.settingsPlaces)),
    // One setting per stage: moving it to another stage drops the old one.
    mutationFn: async (input: PlacesDraft) => {
      const saved = await client.places.save(placesInputOf(input));

      if (config && config.stageId !== input.stageId) await client.places.remove({ id: config.id });

      return saved;
    },
  });

  return (
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={!config}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
    >
      <SettingsSection
        title={t('stage', 'Stage')}
        description={t('places-stage-hint', 'Deals entering this stage have their lines placed.')}
      >
        <StagePicker />
      </SettingsSection>
      <SplitSection />
      <PlaceRules />
      <PrintSection />
    </SettingsForm>
  );
};

/**
 * `/sales/settings/places/:id` (`new` for a blank one): what entering a stage
 * does to a deal's lines, and the slips it prints.
 */
export const PlacePage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('pipeline.manage');
  const configs = useQuery(orpc.places.list.queryOptions());
  const config = configs.data?.find((each) => each.id === id);

  return (
    <SettingsPage
      parent={{
        label: t('product-places', 'Product places'),
        to: paths.settingsPlaces,
        icon: IconPackages,
      }}
      title={
        config
          ? t('edit-product-places', 'Edit product places')
          : t('new-product-places', 'New product places')
      }
      query={configs}
    >
      {id === 'new' || config ? (
        <PlaceForm
          key={config?.updatedAt.toString() ?? 'new'}
          config={config}
          canChange={canChange}
        />
      ) : (
        <EmptyState icon={<IconPackages />} title={t('not-found', 'Not found')} />
      )}
    </SettingsPage>
  );
};
