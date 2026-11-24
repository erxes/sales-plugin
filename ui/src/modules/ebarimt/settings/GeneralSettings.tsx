import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { SettingsForm, SettingsSection } from '~/components/SettingsPage.tsx';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { EbarimtSettings, SettingsInput } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { EbarimtPage } from './EbarimtHeader.tsx';
import {
  BuyerFields,
  EbarimtConfigsLink,
  SendingFields,
  TaxpayerUrlField,
} from './ReceiptFields.tsx';

type Values = Required<SettingsInput>;

const valuesOf = (saved: EbarimtSettings | null): Values => ({
  checkTaxpayerUrl: saved?.checkTaxpayerUrl ?? '',
  skip: saved?.skip ?? false,
  sendEmail: saved?.sendEmail ?? false,
  buyer: saved?.buyer ?? {},
});

const useSchema = () => {
  const { t } = useTranslation('sales');

  return z.object({
    checkTaxpayerUrl: z.union([
      z.url(t('url-needed', 'A full address, such as http://localhost:7080')),
      z.literal(''),
    ]),
  });
};

const GeneralSettingsForm = ({ saved }: { saved: EbarimtSettings | null }) => {
  const { t } = useTranslation('sales');

  const form = useForm<Values>({
    defaultValues: valuesOf(saved),
    resolver: checkWith(useSchema()),
  });

  const save = useMutation(
    orpc.ebarimt.saveSettings.mutationOptions(
      useMutationHandlers([orpc.ebarimt.key()], () =>
        toast({ title: t('settings-saved', 'Settings saved') }),
      ),
    ),
  );

  return (
    <SettingsForm
      form={form}
      canChange={useMe().can('ebarimt.manage')}
      isNew={!saved}
      saving={save.isPending}
      onSave={(values) =>
        // Left empty, the API uses the tax office's own lookup.
        save.mutate({ ...values, checkTaxpayerUrl: values.checkTaxpayerUrl || undefined })
      }
    >
      <SettingsSection
        title={t('ebarimt-merchant', 'Merchant and PosAPI')}
        description={t(
          'ebarimt-merchant-hint',
          'Each POS and pipeline picks one of the organisation’s eBarimt configs on its Payments card; the default config issues for the rest.',
        )}
      >
        <EbarimtConfigsLink />
      </SettingsSection>
      <SettingsSection
        title={t('sending', 'Sending')}
        description={t('sending-hint', 'What happens to a receipt once it is built.')}
      >
        <SendingFields />
      </SettingsSection>
      <SettingsSection
        title={t('buyer', 'Buyer')}
        description={t('buyer-hint', 'How a deal says who the receipt is for.')}
      >
        <BuyerFields />
        <TaxpayerUrlField />
      </SettingsSection>
    </SettingsForm>
  );
};

/**
 * `/sales/settings/ebarimt/general`: how sales builds its receipts. The merchant, its PosAPI
 * and taxes are core's eBarimt configs.
 */
export const EbarimtGeneralPage = () => {
  const { t } = useTranslation('sales');
  const settings = useQuery(orpc.ebarimt.settings.queryOptions());

  return (
    <EbarimtPage title={t('general', 'General')} query={settings}>
      {settings.data !== undefined && (
        <GeneralSettingsForm
          key={settings.data?.updatedAt.toString() ?? 'new'}
          saved={settings.data}
        />
      )}
    </EbarimtPage>
  );
};
