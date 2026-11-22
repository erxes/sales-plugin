import { useMutation, useQuery } from '@tanstack/react-query';
import { toast } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { SettingsForm, SettingsSection } from '~/components/SettingsPage.tsx';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { EbarimtSettings } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { BuyerFields, type Connection, ConnectionFields } from './ConnectionFields.tsx';
import { EbarimtPage } from './EbarimtHeader.tsx';
import { MerchantFields, type ReceiptFieldValues, TaxFields } from './ReceiptFields.tsx';
import { useReceiptRules } from './receiptSchema.ts';

type Values = ReceiptFieldValues & Connection;

const NEW: Values = {
  enabled: true,
  posApiUrl: '',
  checkTaxpayerUrl: '',
  companyRd: '',
  companyName: '',
  merchantTin: '',
  districtCode: '',
  classificationCode: '',
  posNo: '',
  branchNo: '',
  hasVat: true,
  vatPercent: 10,
  hasCityTax: false,
  cityTaxPercent: 0,
  skip: false,
  sendEmail: false,
  buyer: {},
};

const valuesOf = (saved: EbarimtSettings | null): Values =>
  saved
    ? {
        enabled: saved.enabled,
        posApiUrl: saved.posApiUrl,
        checkTaxpayerUrl: saved.checkTaxpayerUrl,
        companyRd: saved.companyRd,
        buyer: saved.buyer,
        companyName: saved.companyName,
        merchantTin: saved.merchantTin,
        districtCode: saved.districtCode,
        classificationCode: saved.classificationCode,
        posNo: saved.posNo,
        branchNo: saved.branchNo,
        hasVat: saved.hasVat,
        vatPercent: saved.vatPercent,
        hasCityTax: saved.hasCityTax,
        cityTaxPercent: saved.cityTaxPercent,
        skip: saved.skip,
        sendEmail: saved.sendEmail,
      }
    : NEW;

const useSchema = () => {
  const rules = useReceiptRules();

  return z.object({
    ...rules.org,
    posApiUrl: rules.url,
    checkTaxpayerUrl: z.union([rules.url, z.literal('')]).optional(),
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
        save.mutate({
          ...values,
          // Left empty, the API uses the tax office's own lookup.
          checkTaxpayerUrl: values.checkTaxpayerUrl || undefined,
          companyName: values.companyName ?? '',
          merchantTin: values.merchantTin ?? '',
          districtCode: values.districtCode ?? '',
          classificationCode: values.classificationCode ?? '',
        })
      }
    >
      <SettingsSection
        title={t('connection', 'Connection')}
        description={t('connection-hint', 'Where PosAPI runs; eBarimt is off until this is saved.')}
      >
        <ConnectionFields />
      </SettingsSection>
      <SettingsSection
        title={t('merchant', 'Merchant')}
        description={t('merchant-hint', 'The company printed on every receipt.')}
      >
        <MerchantFields />
      </SettingsSection>
      <SettingsSection
        title={t('taxes', 'Taxes')}
        description={t(
          'taxes-hint',
          'What a receipt charges, unless a stage or a tax rule differs.',
        )}
      >
        <TaxFields />
      </SettingsSection>
      <SettingsSection
        title={t('buyer', 'Buyer')}
        description={t('buyer-hint', 'How a deal says who the receipt is for.')}
      >
        <BuyerFields />
      </SettingsSection>
    </SettingsForm>
  );
};

/**
 * `/sales/settings/ebarimt/general`: the organisation's PosAPI connection and
 * default receipt settings; eBarimt is off until saved.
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
