import { IconBuildingStore } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm, useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { Picker } from '~/components/Picker.tsx';
import {
  FieldGrid,
  SettingField,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsForm, SettingsSection } from '~/components/SettingsPage.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { ErkhetPosConfig, ErkhetPosInput } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { InheritedSwitch, PayFieldsSection, RulesSetting } from './ErkhetFields.tsx';
import { ErkhetPage } from './ErkhetHeader.tsx';

type Values = Required<Omit<ErkhetPosInput, 'userEmail'>> & { userEmail: string };

const valuesOf = (config?: ErkhetPosConfig): Values => ({
  posId: config?.posId ?? '',
  enabled: config?.enabled ?? true,
  userEmail: config?.userEmail ?? '',
  defaultPay: config?.defaultPay ?? null,
  payFields: config?.payFields ?? {},
  account: config?.account ?? '',
  location: config?.location ?? '',
  hasVat: config?.hasVat ?? null,
  hasCityTax: config?.hasCityTax ?? null,
  ruleIds: config?.ruleIds ?? [],
});

const useSchema = () => {
  const { t } = useTranslation('sales');

  return z.object({
    posId: z.string().min(1, t('pos-needed', 'Pick a POS')),
    userEmail: z.union([z.email(t('email-needed', 'An email address')), z.literal('')]),
  });
};

const Basics = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();
  const pos = useQuery(orpc.pos.list.queryOptions({ input: {} }));
  const options = (pos.data ?? []).map((each) => ({ value: each.id, label: each.name }));

  return (
    <SettingsSection
      title={t('pos', 'POS')}
      description={t('erkhet-pos-config-hint', 'Each paid order goes to Erkhet, and its return.')}
    >
      <SwitchSetting
        control={control}
        name="enabled"
        label={t('erkhet-enabled', 'Send to Erkhet')}
      />
      <FieldGrid>
        <SettingField control={control} name="posId" label={t('pos', 'POS')}>
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('pos', 'POS')}
              placeholder={t('pick-pos', 'Pick a POS')}
              loading={pos.isPending}
              options={options}
              value={field.value}
              onChange={(next) => field.onChange(next ?? '')}
            />
          )}
        </SettingField>
        <TextSetting
          control={control}
          name="userEmail"
          label={t('erkhet-user-email', 'Accountant email')}
          placeholder={t('as-general', 'As in General')}
        />
        <TextSetting
          control={control}
          name="account"
          label={t('erkhet-account', 'Stock account')}
          description={t('erkhet-codes-hint', 'Several separated by commas.')}
        />
        <TextSetting
          control={control}
          name="location"
          label={t('erkhet-location', 'Stock location')}
          description={t('erkhet-codes-hint', 'Several separated by commas.')}
        />
      </FieldGrid>
    </SettingsSection>
  );
};

const Taxes = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();
  const posId = useWatch({ control, name: 'posId' });

  const pos = useQuery({
    ...orpc.pos.get.queryOptions({ input: { id: posId } }),
    enabled: Boolean(posId),
  });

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
      <PayFieldsSection types={pos.data?.paymentTypes ?? []} inheritDefault />
    </>
  );
};

const Editor = ({ config, canChange }: { config?: ErkhetPosConfig; canChange: boolean }) => {
  const navigate = useNavigate();

  const form = useForm<Values>({
    defaultValues: valuesOf(config),
    resolver: checkWith(useSchema()),
  });

  const save = useMutation({
    ...useMutationHandlers([orpc.erkhet.key()], () => void navigate(paths.settingsErkhetPosList)),
    // One config per POS: moving it to another POS drops the old one.
    mutationFn: async (input: ErkhetPosInput) => {
      const saved = await client.erkhet.savePosConfig(input);

      if (config && config.posId !== input.posId) {
        await client.erkhet.removePosConfig({ id: config.id });
      }

      return saved;
    },
  });

  return (
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={!config}
      saving={save.isPending}
      onSave={({ userEmail, ...values }) =>
        save.mutate({ ...values, userEmail: userEmail.trim() || null })
      }
    >
      <Basics />
      <Taxes />
    </SettingsForm>
  );
};

/** `/sales/settings/erkhet/pos/:id` (`new` for a blank one): how a POS's orders go to Erkhet. */
export const ErkhetPosPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('erkhet.manage');
  const configs = useQuery(orpc.erkhet.posConfigs.queryOptions());
  const config = configs.data?.find((each) => each.id === id);
  const found = id === 'new' || config;

  return (
    <ErkhetPage
      title={config?.posName ?? t('new-erkhet-pos', 'New POS')}
      icon={IconBuildingStore}
      query={configs}
    >
      {found ? (
        <Editor key={config?.updatedAt.toString() ?? 'new'} config={config} canChange={canChange} />
      ) : (
        <EmptyState icon={<IconBuildingStore />} title={t('not-found', 'Not found')} />
      )}
    </ErkhetPage>
  );
};
