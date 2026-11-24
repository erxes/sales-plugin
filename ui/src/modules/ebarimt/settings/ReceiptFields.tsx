import { useQuery } from '@tanstack/react-query';
import type { FieldPath, FieldValues } from 'react-hook-form';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import {
  ChoiceSetting,
  FieldGrid,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { paths } from '~/layout/paths.ts';
import type { Overrides, SettingsInput } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

type Sending = Pick<Overrides, 'skip' | 'sendEmail'>;

/**
 * Sending to PosAPI, and emailing the buyer. On a stage's form `inherited` holds the
 * organisation's values, shown until the stage sets its own.
 */
export const SendingFields = ({ inherited }: { inherited?: Sending }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Sending>();

  const labels = {
    skip: t('skip-ebarimt', 'Keep receipts without sending them to eBarimt'),
    sendEmail: t('send-email', 'Email the receipt to the buyer'),
  };

  // A stage's switch shows the organisation's value until the stage sets its own.
  const toggle = (key: keyof Sending) => ({
    isOn: (value: boolean | undefined) => value ?? inherited?.[key] ?? false,
    valueOf: (next: boolean) => next,
  });

  return (
    <div className="flex flex-col gap-4">
      {(['skip', 'sendEmail'] as const).map((key) => (
        <SwitchSetting
          key={key}
          control={control}
          name={key}
          label={labels[key]}
          toggle={toggle(key)}
        />
      ))}
    </div>
  );
};

/** Where the merchant, its PosAPI and its taxes are kept: core's eBarimt configs. */
export const EbarimtConfigsLink = () => {
  const { t } = useTranslation('sales');

  return (
    <Link
      to={paths.coreEbarimt}
      className="text-sm text-primary-text underline-offset-4 hover:underline"
    >
      {t('manage-ebarimt', 'Manage in Settings › eBarimt')}
    </Link>
  );
};

/** The tax office's taxpayer lookup, which finds a company buyer's tax number. */
export const TaxpayerUrlField = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Pick<SettingsInput, 'checkTaxpayerUrl'>>();

  return (
    <FieldGrid>
      <TextSetting
        control={control}
        name="checkTaxpayerUrl"
        type="url"
        label={t('taxpayer-url', 'Taxpayer lookup address')}
        description={t('taxpayer-url-hint', 'Left empty, the tax office’s own.')}
      />
    </FieldGrid>
  );
};

/** One of core's eBarimt configs for `name`; `inherit` names leaving it to a broader one. */
export const EbarimtConfigField = <T extends FieldValues>({
  name,
  inherit,
}: {
  name: FieldPath<T>;
  inherit: string;
}) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<T>();
  const options = useQuery(orpc.payments.options.queryOptions());

  const choices = Object.fromEntries(
    (options.data?.ebarimtConfigs ?? []).map((config) => [config.id, config.name]),
  );

  return (
    <ChoiceSetting
      control={control}
      name={name}
      label={t('ebarimt-config', 'eBarimt config')}
      choices={choices}
      inherit={inherit}
    />
  );
};

/** Which deal properties say who buys: a person or a company, and its number. */
export const BuyerFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Pick<SettingsInput, 'buyer'>>();

  return (
    <div className="flex flex-col gap-4">
      <FieldGrid>
        <TextSetting
          control={control}
          name="buyer.billTypeField"
          blank="undefined"
          label={t('bill-type-field', 'Deal property: person or company')}
          description={t(
            'bill-type-field-hint',
            'Its value B2B, Company or 3 makes a company receipt.',
          )}
        />
        <TextSetting
          control={control}
          name="buyer.regNoField"
          blank="undefined"
          label={t('reg-no-field', 'Deal property: registration number')}
        />
      </FieldGrid>
      <SwitchSetting
        control={control}
        name="buyer.useDealCompany"
        label={t('use-deal-company', "Use the deal's company code as the buyer")}
      />
    </div>
  );
};
