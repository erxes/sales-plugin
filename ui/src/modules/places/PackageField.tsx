import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import { SettingField } from '~/components/SettingsFields.tsx';
import type { PlacesDraft } from './placesDraft.ts';

/**
 * The product field that holds how many units make a package: one of core's number fields on
 * products, kept by id so a renamed key still reads.
 */
export const PackageField = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PlacesDraft>();

  const fields = useQuery({
    ...core.dataFields.list.queryOptions({ input: { recordType: 'core.product' } }),
    staleTime: 60_000,
  });

  return (
    <SettingField
      control={control}
      name="packageField"
      label={t('package-field', 'Package size field')}
      description={t(
        'package-field-hint',
        "The products' number field that holds how many units make a package, such as 12 for a 12-pack.",
      )}
    >
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={t('package-field', 'Package size field')}
          none={t('no-package-field', 'None: no packages')}
          loading={fields.isPending}
          options={(fields.data?.data ?? [])
            .filter((each) => each.type === 'number' || each.id === field.value)
            .map((each) => ({ value: each.id, label: each.label }))}
          value={field.value || null}
          onChange={(id) => field.onChange(id ?? '')}
        />
      )}
    </SettingField>
  );
};
