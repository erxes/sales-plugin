import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { FieldGrid, SwitchSetting, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsForm, SettingsSection } from '~/components/SettingsPage.tsx';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { ErkhetSettings, ErkhetSettingsInput } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useErkhetLabels } from '@/erkhet/labels.ts';
import { ChoiceSetting } from './ErkhetFields.tsx';
import { ErkhetPage } from './ErkhetHeader.tsx';

type Values = Required<Omit<ErkhetSettingsInput, 'apiSecret' | 'apiToken'>> & {
  apiSecret: string;
  apiToken: string;
};

const valuesOf = (saved: ErkhetSettings | null): Values => ({
  enabled: saved?.enabled ?? true,
  url: saved?.url ?? '',
  apiKey: saved?.apiKey ?? '',
  apiSecret: '',
  apiToken: '',
  userEmail: saved?.userEmail ?? '',
  defaultPay: saved?.defaultPay ?? 'debtAmount',
  hasVat: saved?.hasVat ?? false,
  hasCityTax: saved?.hasCityTax ?? false,
  costAccount: saved?.costAccount ?? '',
  saleAccount: saved?.saleAccount ?? '',
  productCategoryCode: saved?.productCategoryCode ?? '',
  defaultCustomer: saved?.defaultCustomer ?? '',
  customerCategoryCode: saved?.customerCategoryCode ?? '',
  companyCategoryCode: saved?.companyCategoryCode ?? '',
  customerDefaultName: saved?.customerDefaultName ?? '',
});

/** The secret and token are needed the first time; left empty later, the saved ones stay. */
const useSchema = (isNew: boolean) => {
  const { t } = useTranslation('sales');
  const needed = t('needed', 'Needed');
  const secret = isNew ? z.string().trim().min(1, needed) : z.string();

  return z.object({
    url: z.url(t('url-needed', 'A web address, such as https://erkhet.mn')),
    apiKey: z.string().trim().min(1, needed),
    apiSecret: secret,
    apiToken: secret,
    userEmail: z.email(t('email-needed', 'An email address')),
  });
};

const Connection = ({ isNew }: { isNew: boolean }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();
  const kept = isNew ? undefined : t('kept-secret', 'Saved. Leave empty to keep it.');

  return (
    <SettingsSection
      title={t('connection', 'Connection')}
      description={t('erkhet-connection-hint', 'Where Erkhet runs and the keys it gave you.')}
    >
      <SwitchSetting
        control={control}
        name="enabled"
        label={t('erkhet-enabled', 'Send to Erkhet')}
        description={t('erkhet-enabled-hint', 'Off, nothing goes to Erkhet.')}
      />
      <FieldGrid>
        <TextSetting control={control} name="url" type="url" label={t('erkhet-url', 'Address')} />
        <TextSetting control={control} name="apiKey" label={t('api-key', 'API key')} />
        <TextSetting
          control={control}
          name="apiSecret"
          type="password"
          label={t('api-secret', 'API secret')}
          description={kept}
        />
        <TextSetting
          control={control}
          name="apiToken"
          type="password"
          label={t('api-token', 'Token')}
          description={kept}
        />
        <TextSetting
          control={control}
          name="userEmail"
          label={t('erkhet-user-email', 'Accountant email')}
          description={t('erkhet-user-email-hint', 'The Erkhet user documents are posted as.')}
        />
      </FieldGrid>
    </SettingsSection>
  );
};

const Documents = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();
  const labels = useErkhetLabels();

  return (
    <SettingsSection
      title={t('erkhet-documents', 'Sales documents')}
      description={t(
        'erkhet-documents-hint',
        'What a sale sends, unless its stage or POS differs.',
      )}
    >
      <FieldGrid>
        <ChoiceSetting
          control={control}
          name="defaultPay"
          label={t('erkhet-default-pay', 'Default payment')}
          choices={labels.payField}
        />
        <TextSetting
          control={control}
          name="defaultCustomer"
          label={t('erkhet-default-customer', 'Customer code without a buyer')}
        />
      </FieldGrid>
      <SwitchSetting control={control} name="hasVat" label={t('has-vat', 'VAT')} />
      <SwitchSetting control={control} name="hasCityTax" label={t('has-city-tax', 'City tax')} />
    </SettingsSection>
  );
};

const Catalog = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();

  const fields: [keyof Values, string][] = [
    ['costAccount', t('erkhet-cost-account', 'Cost account')],
    ['saleAccount', t('erkhet-sale-account', 'Sales account')],
    ['productCategoryCode', t('erkhet-product-category', 'Product category code')],
    ['customerCategoryCode', t('erkhet-customer-category', 'Customer category code')],
    ['companyCategoryCode', t('erkhet-company-category', 'Company category code')],
    ['customerDefaultName', t('erkhet-customer-name', 'Name for a customer without one')],
  ];

  return (
    <SettingsSection
      title={t('erkhet-catalog', 'Products and contacts')}
      description={t(
        'erkhet-catalog-hint',
        'Products, customers and companies with a code are copied to Erkhet with these.',
      )}
    >
      <FieldGrid>
        {fields.map(([name, label]) => (
          <TextSetting key={name} control={control} name={name} label={label} />
        ))}
      </FieldGrid>
    </SettingsSection>
  );
};

const Editor = ({ saved }: { saved: ErkhetSettings | null }) => {
  const { t } = useTranslation('sales');

  const form = useForm<Values>({
    defaultValues: valuesOf(saved),
    resolver: checkWith(useSchema(!saved)),
  });

  const save = useMutation(
    orpc.erkhet.saveSettings.mutationOptions(
      useMutationHandlers([orpc.erkhet.key()], () =>
        toast({ title: t('settings-saved', 'Settings saved') }),
      ),
    ),
  );

  return (
    <SettingsForm
      form={form}
      canChange={useMe().can('erkhet.manage')}
      isNew={!saved}
      saving={save.isPending}
      onSave={({ apiSecret, apiToken, ...values }) =>
        save.mutate({
          ...values,
          apiSecret: apiSecret.trim() || undefined,
          apiToken: apiToken.trim() || undefined,
        })
      }
    >
      <Connection isNew={!saved} />
      <Documents />
      <Catalog />
    </SettingsForm>
  );
};

/** `/sales/settings/erkhet/general`: the Erkhet connection and what documents send by default. */
export const ErkhetGeneralPage = () => {
  const { t } = useTranslation('sales');
  const settings = useQuery(orpc.erkhet.settings.queryOptions());

  return (
    <ErkhetPage title={t('general', 'General')} query={settings}>
      {settings.data !== undefined && (
        <Editor key={settings.data?.updatedAt.toString() ?? 'new'} saved={settings.data} />
      )}
    </ErkhetPage>
  );
};
