import { IconSearch } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Form, Input, Spinner, toast } from 'erxes-ui';
import { useFormContext } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import {
  FieldGrid,
  SettingField,
  SwitchSetting,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import type { SettingsInput } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import type { ReceiptFieldValues } from './ReceiptFields.tsx';

export type Connection = Pick<
  SettingsInput,
  'enabled' | 'posApiUrl' | 'checkTaxpayerUrl' | 'companyRd' | 'buyer'
>;

type Values = Connection & ReceiptFieldValues;

/** Fills the tax number and name from the registration number, as the tax office knows them. */
const CompanyLookup = ({ no }: { no: string }) => {
  const { t } = useTranslation('sales');
  const { setValue } = useFormContext<Values>();

  const lookup = useMutation(
    orpc.ebarimt.findCompany.mutationOptions({
      onSuccess: ({ tin, name }) => {
        setValue('merchantTin', tin, { shouldDirty: true, shouldValidate: true });

        if (name) setValue('companyName', name, { shouldDirty: true, shouldValidate: true });
      },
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

/** Whether eBarimt is on, where PosAPI is, and the company it issues for. */
export const ConnectionFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();

  return (
    <div className="flex flex-col gap-4">
      <SwitchSetting
        control={control}
        name="enabled"
        label={t('ebarimt-enabled', 'Issue eBarimt receipts')}
      />
      <FieldGrid>
        <TextSetting
          control={control}
          name="posApiUrl"
          type="url"
          label={t('posapi-url', 'PosAPI address')}
          placeholder="http://localhost:7080"
        />
        <TextSetting
          control={control}
          name="checkTaxpayerUrl"
          type="url"
          label={t('taxpayer-url', 'Taxpayer lookup address')}
        />
      </FieldGrid>
      <SettingField
        control={control}
        name="companyRd"
        label={t('company-rd', 'Company registration number')}
        description={t('company-rd-hint', 'Look up fills the tax number and the company name.')}
        controlInside
      >
        {(field) => (
          <span className="flex gap-2">
            <Form.Control>
              <Input
                name={field.name}
                ref={field.ref}
                onBlur={field.onBlur}
                maxLength={50}
                value={field.value ?? ''}
                onChange={field.onChange}
              />
            </Form.Control>
            <CompanyLookup no={field.value ?? ''} />
          </span>
        )}
      </SettingField>
    </div>
  );
};

/** Which deal properties say who buys: a person or a company, and its number. */
export const BuyerFields = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<Values>();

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
