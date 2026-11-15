import { IconPlugConnected, IconSearch } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Spinner, toast } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormRow, SwitchRow } from '~/components/FormSheet.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import type { SettingsInput } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import type { ReceiptFieldValues } from './ReceiptFields.tsx';

export type Connection = Pick<
  SettingsInput,
  'enabled' | 'posApiUrl' | 'checkTaxpayerUrl' | 'companyRd' | 'buyer'
>;

/** Fills the tax number and name from the registration number, as the tax office knows them. */
const CompanyLookup = ({
  no,
  onFound,
}: {
  no: string;
  onFound: (found: ReceiptFieldValues) => void;
}) => {
  const { t } = useTranslation('sales');

  const lookup = useMutation(
    orpc.ebarimt.findCompany.mutationOptions({
      onSuccess: ({ tin, name }) =>
        onFound({ merchantTin: tin, ...(name ? { companyName: name } : {}) }),
      onError: (error) =>
        toast({
          variant: 'destructive',
          title: t('lookup-failed', 'Not found'),
          description: error.message,
        }),
    }),
  );

  return (
    <Button
      type="button"
      variant="outline"
      disabled={no.trim().length < 7 || lookup.isPending}
      onClick={() => lookup.mutate({ no })}
    >
      {lookup.isPending ? <Spinner size="sm" /> : <IconSearch className="size-4" />}
      {t('look-up', 'Look up')}
    </Button>
  );
};

type Buyer = NonNullable<Connection['buyer']>;

/** Which deal properties say who buys: a person or a company, and its number. */
const BuyerFields = ({ buyer, onChange }: { buyer: Buyer; onChange: (buyer: Buyer) => void }) => {
  const { t } = useTranslation('sales');

  return (
    <>
      <FormRow
        id="ebarimt-bill-type-field"
        label={t('bill-type-field', 'Deal property: person or company')}
        hint={t('bill-type-field-hint', 'Its value B2B, Company or 3 makes a company receipt.')}
        icon={FIELD_ICONS.billType}
      >
        <Input
          id="ebarimt-bill-type-field"
          maxLength={100}
          value={buyer.billTypeField ?? ''}
          onChange={(event) =>
            onChange({ ...buyer, billTypeField: event.target.value || undefined })
          }
        />
      </FormRow>
      <FormRow
        id="ebarimt-reg-no-field"
        label={t('reg-no-field', 'Deal property: registration number')}
        icon={FIELD_ICONS.number}
      >
        <Input
          id="ebarimt-reg-no-field"
          maxLength={100}
          value={buyer.regNoField ?? ''}
          onChange={(event) => onChange({ ...buyer, regNoField: event.target.value || undefined })}
        />
      </FormRow>
      <SwitchRow
        label={t('deal-company', 'Deal company')}
        icon={FIELD_ICONS.company}
        text={t('use-deal-company', "Use the deal's company code as the buyer")}
        checked={buyer.useDealCompany ?? false}
        onChange={(useDealCompany) => onChange({ ...buyer, useDealCompany })}
      />
    </>
  );
};

/** Whether eBarimt is on, where PosAPI is, and how a deal names its buyer. */
export const ConnectionFields = ({
  value,
  onChange,
  onCompanyFound,
}: {
  value: Connection;
  onChange: (patch: Partial<Connection>) => void;
  onCompanyFound: (found: ReceiptFieldValues) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <div className="flex flex-col gap-1">
      <SwitchRow
        label={t('enabled', 'Enabled')}
        icon={FIELD_ICONS.tax}
        text={t('ebarimt-enabled', 'Issue eBarimt receipts')}
        checked={value.enabled ?? true}
        onChange={(enabled) => onChange({ enabled })}
      />
      <FormRow
        id="ebarimt-posapi"
        label={t('posapi-url', 'PosAPI address')}
        icon={IconPlugConnected}
      >
        <Input
          id="ebarimt-posapi"
          type="url"
          required
          placeholder="http://localhost:7080"
          value={value.posApiUrl}
          onChange={(event) => onChange({ posApiUrl: event.target.value })}
        />
      </FormRow>
      <FormRow
        id="ebarimt-taxpayer"
        label={t('taxpayer-url', 'Taxpayer lookup address')}
        icon={IconPlugConnected}
      >
        <Input
          id="ebarimt-taxpayer"
          type="url"
          value={value.checkTaxpayerUrl ?? ''}
          onChange={(event) => onChange({ checkTaxpayerUrl: event.target.value })}
        />
      </FormRow>
      <FormRow
        id="ebarimt-company-rd"
        label={t('company-rd', 'Company registration number')}
        icon={FIELD_ICONS.number}
      >
        <span className="flex gap-2">
          <Input
            id="ebarimt-company-rd"
            maxLength={50}
            value={value.companyRd ?? ''}
            onChange={(event) => onChange({ companyRd: event.target.value })}
          />
          <CompanyLookup no={value.companyRd ?? ''} onFound={onCompanyFound} />
        </span>
      </FormRow>
      <BuyerFields buyer={value.buyer ?? {}} onChange={(buyer) => onChange({ buyer })} />
    </div>
  );
};
