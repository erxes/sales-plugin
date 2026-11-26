import { useQuery } from '@tanstack/react-query';
import { Button } from 'erxes-ui';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { Picker, type PickerOption } from '~/components/Picker.tsx';
import {
  ChoiceSetting,
  FieldGrid,
  SettingField,
  SwitchSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { paths } from '~/layout/paths.ts';
import { orpc } from '~/orpc.ts';
import type { PosValues } from '@/pos/settings/posDraft.ts';
import { usePapaSizeLabels, usePapaStepLabels } from './labels.ts';

type IdField =
  | 'deliveryConfig.papa.addressId'
  | 'deliveryConfig.papa.categoryId'
  | 'deliveryConfig.papa.conditionId'
  | `deliveryConfig.papa.stages.${'sent' | 'inTransit' | 'delivered' | 'cancelled' | 'failed'}`;

/** One of `options`, or none, as a field of the POS's form. */
const PickSetting = ({
  name,
  label,
  options,
  loading,
  none,
}: {
  name: IdField;
  label: string;
  options: PickerOption[];
  loading?: boolean;
  none: string;
}) => {
  const { control } = useFormContext<PosValues>();

  return (
    <SettingField control={control} name={name} label={label}>
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={label}
          none={none}
          loading={loading}
          options={options}
          value={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

const asOptions = (rows: { id: string; name: string }[] = []) =>
  rows.map((row) => ({ value: row.id, label: row.name }));

const STEPS = ['sent', 'inTransit', 'delivered', 'cancelled', 'failed'] as const;

/** Where Papa picks up, and how it carries the POS's deliveries. */
const Pickup = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const addresses = useQuery(orpc.papa.addresses.queryOptions());
  const choices = useQuery(orpc.papa.choices.queryOptions());
  const none = t('none', 'None');

  return (
    <>
      <FieldGrid>
        <PickSetting
          name="deliveryConfig.papa.addressId"
          label={t('papa-pickup', 'Pick-up address')}
          none={none}
          loading={addresses.isPending}
          options={(addresses.data ?? []).map((row) => ({
            value: row.id,
            label: row.address ?? row.id,
          }))}
        />
        <ChoiceSetting
          control={control}
          name="deliveryConfig.papa.size"
          label={t('papa-size', 'Parcel size')}
          inherit={t('papa-size-default', 'Small, unless set')}
          choices={usePapaSizeLabels()}
        />
        <PickSetting
          name="deliveryConfig.papa.categoryId"
          label={t('papa-category', 'Cargo category')}
          none={none}
          loading={choices.isPending}
          options={asOptions(choices.data?.categories)}
        />
        <PickSetting
          name="deliveryConfig.papa.conditionId"
          label={t('papa-condition', 'Cargo condition')}
          none={none}
          loading={choices.isPending}
          options={asOptions(choices.data?.conditions)}
        />
      </FieldGrid>
      <SettingField
        control={control}
        name="deliveryConfig.papa.carGroups"
        label={t('papa-vehicles', 'Vehicles')}
      >
        {(field) => (
          <Picker
            variant="outline"
            className="w-full"
            label={t('papa-vehicles', 'Vehicles')}
            options={[
              { value: 'all', label: t('papa-vehicles-all', 'Any vehicle') },
              { value: 'car', label: t('papa-vehicles-car', 'Cars only') },
              { value: 'light', label: t('papa-vehicles-light', 'On foot, moped or bicycle') },
            ]}
            value={field.value?.length === 1 ? field.value[0] : 'all'}
            onChange={(value) =>
              field.onChange(value === 'car' || value === 'light' ? [value] : [])
            }
          />
        )}
      </SettingField>
    </>
  );
};

/** The delivery pipeline's stage for each step of a delivery. */
const Stages = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const pipelineId = useWatch({ control, name: 'deliveryConfig.pipelineId' });
  const steps = usePapaStepLabels();

  const stages = useQuery({
    ...orpc.stages.list.queryOptions({ input: { pipelineId: pipelineId ?? '' } }),
    enabled: Boolean(pipelineId),
  });

  if (!pipelineId) {
    return (
      <p className="text-sm text-muted-foreground">
        {t(
          'papa-stages-need-pipeline',
          'Pick the delivery deal’s pipeline above to move its deal by Papa’s steps.',
        )}
      </p>
    );
  }

  const options = (stages.data ?? []).map((stage) => ({ value: stage.id, label: stage.name }));

  return (
    <FieldGrid>
      {STEPS.map((step) => (
        <PickSetting
          key={step}
          name={`deliveryConfig.papa.stages.${step}`}
          label={steps[step]}
          none={t('papa-stage-stay', 'Leave it where it is')}
          loading={stages.isPending}
          options={options}
        />
      ))}
    </FieldGrid>
  );
};

/** A POS's Papa delivery: on or off, sent on its own or by hand, and the deal's stages. */
export const PosPapaFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<PosValues>();
  const account = useQuery(orpc.papa.account.queryOptions());
  const enabled = useWatch({ control, name: 'deliveryConfig.papa.enabled' });

  return (
    <SettingsSection
      title={t('papa', 'Papa delivery')}
      description={t('papa-pos-hint', 'Papa Logistic drivers deliver this POS’s delivery orders.')}
    >
      {account.data === null ? (
        <div className="flex items-center gap-3 text-sm text-muted-foreground">
          {t('papa-not-connected', 'Connect the Papa account first.')}
          <Button size="sm" variant="outline" render={<Link to={paths.settingsPapa} />}>
            {t('papa-connect', 'Connect Papa')}
          </Button>
        </div>
      ) : (
        <>
          <SwitchSetting
            control={control}
            name="deliveryConfig.papa.enabled"
            label={t('papa-enabled', 'Deliver with Papa')}
          />
          {enabled && (
            <>
              <SwitchSetting
                control={control}
                name="deliveryConfig.papa.autoSend"
                label={t('papa-auto-send', 'Send paid orders on their own')}
                description={t(
                  'papa-auto-send-hint',
                  'A paid delivery order with an address, a map pin and a phone goes to Papa without staff.',
                )}
              />
              <Pickup />
              <Stages />
            </>
          )}
        </>
      )}
    </SettingsSection>
  );
};
