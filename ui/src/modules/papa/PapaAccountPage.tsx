import { IconTruckDelivery } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm, useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { ChoiceSetting, FieldGrid, TextSetting } from '~/components/SettingsFields.tsx';
import { SettingsForm, SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { PapaAccount } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Values = {
  environment: 'live' | 'test';
  clientId: string;
  clientSecret: string;
  staffPhone: string;
  staffEmail: string;
  staffFirstname: string;
  staffLastname: string;
};

const valuesOf = (saved: PapaAccount | null): Values => ({
  environment: saved?.environment ?? 'test',
  clientId: saved?.clientId ?? '',
  clientSecret: '',
  staffPhone: '',
  staffEmail: '',
  staffFirstname: '',
  staffLastname: '',
});

/** The secret is needed the first time; left empty later, the saved one stays. */
const useSchema = (isNew: boolean) => {
  const { t } = useTranslation('sales');
  const needed = t('needed', 'Needed');

  return z.object({
    clientId: z.string().trim().min(1, needed),
    clientSecret: isNew ? z.string().trim().min(1, needed) : z.string(),
  });
};

const Connection = ({ isNew }: { isNew: boolean }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();

  return (
    <SettingsSection
      title={t('connection', 'Connection')}
      description={t(
        'papa-connection-hint',
        'The client id and secret Papa gave the business. Papa checks them on Save.',
      )}
    >
      <FieldGrid>
        <ChoiceSetting
          control={control}
          name="environment"
          label={t('papa-environment', 'Papa server')}
          choices={{ live: t('papa-live', 'Live'), test: t('papa-test', 'Test') }}
        />
        <TextSetting control={control} name="clientId" label={t('papa-client-id', 'Client id')} />
        <TextSetting
          control={control}
          name="clientSecret"
          type="password"
          label={t('papa-client-secret', 'Client secret')}
          description={isNew ? undefined : t('kept-secret', 'Saved. Leave empty to keep it.')}
        />
      </FieldGrid>
    </SettingsSection>
  );
};

/** Only used when the Papa account has no staff member to create orders as. */
const Staff = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();

  return (
    <SettingsSection
      title={t('papa-staff', 'Papa staff member')}
      description={t(
        'papa-staff-hint',
        'Only if the Papa account has no staff member yet: erxes makes this one and creates orders as them.',
      )}
    >
      <FieldGrid>
        <TextSetting control={control} name="staffLastname" label={t('last-name', 'Last name')} />
        <TextSetting
          control={control}
          name="staffFirstname"
          label={t('first-name', 'First name')}
        />
        <TextSetting control={control} name="staffPhone" label={t('phone', 'Phone')} />
        <TextSetting control={control} name="staffEmail" label={t('email', 'Email')} />
      </FieldGrid>
    </SettingsSection>
  );
};

const staffOf = (values: Values) =>
  values.staffPhone && values.staffEmail && values.staffFirstname && values.staffLastname
    ? {
        phone: values.staffPhone,
        email: values.staffEmail,
        firstname: values.staffFirstname,
        lastname: values.staffLastname,
      }
    : undefined;

const AccountForm = ({ saved }: { saved: PapaAccount | null }) => {
  const { t } = useTranslation('sales');

  const form = useForm<Values>({
    defaultValues: valuesOf(saved),
    resolver: checkWith(useSchema(!saved)),
  });

  const save = useMutation(
    orpc.papa.saveAccount.mutationOptions(
      useMutationHandlers([orpc.papa.key()], () =>
        toast({ title: t('settings-saved', 'Settings saved') }),
      ),
    ),
  );

  return (
    <SettingsForm
      form={form}
      canChange={useMe().can('papa.manage')}
      isNew={!saved}
      saving={save.isPending}
      onSave={(values) =>
        save.mutate({
          environment: values.environment,
          clientId: values.clientId.trim(),
          clientSecret: values.clientSecret.trim() || undefined,
          staff: staffOf(values),
        })
      }
    >
      <Connection isNew={!saved} />
      <Staff />
    </SettingsForm>
  );
};

/** `/sales/settings/papa`: the organisation's Papa Logistic account. */
export const PapaAccountPage = () => {
  const { t } = useTranslation('sales');
  const account = useQuery(orpc.papa.account.queryOptions());

  return (
    <SettingsPage title={t('papa', 'Papa delivery')} icon={IconTruckDelivery} query={account}>
      {account.data !== undefined && (
        <AccountForm key={account.data?.updatedAt.toString() ?? 'new'} saved={account.data} />
      )}
    </SettingsPage>
  );
};
