import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PageContainer, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FormSection } from '~/components/FormSheet.tsx';
import { ErrorState, Loading } from '~/components/States.tsx';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { EbarimtSettings } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { type Connection, ConnectionFields } from './ConnectionFields.tsx';
import { EbarimtHeader } from './EbarimtHeader.tsx';
import { ReceiptFields, type ReceiptFieldValues } from './ReceiptFields.tsx';

type Draft = ReceiptFieldValues & Connection;

const NEW: Draft = {
  enabled: true,
  posApiUrl: '',
  hasVat: true,
  vatPercent: 10,
  hasCityTax: false,
  cityTaxPercent: 0,
  skip: false,
  sendEmail: false,
  buyer: {},
};

const draftOf = (saved: EbarimtSettings | null): Draft =>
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

const Editor = ({ saved }: { saved: EbarimtSettings | null }) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const [draft, setDraft] = useState(() => draftOf(saved));
  const set = (patch: Partial<Draft>) => setDraft((current) => ({ ...current, ...patch }));

  const save = useMutation(
    orpc.ebarimt.saveSettings.mutationOptions(useMutationHandlers([orpc.ebarimt.key()])),
  );

  const canChange = me.can('ebarimt.manage');

  return (
    <>
      <EbarimtHeader title={t('general', 'General')}>
        {canChange && (
          <Button type="submit" form="ebarimt-settings" disabled={save.isPending}>
            {save.isPending && <Spinner size="sm" />}
            {t('save', 'Save')}
          </Button>
        )}
      </EbarimtHeader>
      <div className="styled-scroll min-h-0 flex-1 overflow-y-auto">
        <form
          id="ebarimt-settings"
          className="mx-auto w-full max-w-2xl p-6"
          onSubmit={(event) => {
            event.preventDefault();
            save.mutate({
              ...draft,
              companyName: draft.companyName ?? '',
              merchantTin: draft.merchantTin ?? '',
              districtCode: draft.districtCode ?? '',
              classificationCode: draft.classificationCode ?? '',
            });
          }}
        >
          <fieldset disabled={!canChange} className="flex flex-col gap-4">
            <FormSection title={t('connection', 'Connection')}>
              <ConnectionFields value={draft} onChange={set} onCompanyFound={set} />
            </FormSection>
            <FormSection title={t('merchant-and-taxes', 'Merchant and taxes')}>
              <ReceiptFields idPrefix="ebarimt" value={draft} onChange={set} />
            </FormSection>
          </fieldset>
        </form>
      </div>
    </>
  );
};

/**
 * `/sales/settings/ebarimt/general`: the organisation's PosAPI connection and default
 * receipt settings, a form page with Save in the header; eBarimt is off until saved.
 */
export const EbarimtGeneralPage = () => {
  const { t } = useTranslation('sales');
  const settings = useQuery(orpc.ebarimt.settings.queryOptions());

  return (
    <PageContainer>
      {settings.data !== undefined ? (
        <Editor key={settings.data?.updatedAt.toString() ?? 'new'} saved={settings.data} />
      ) : (
        <>
          <EbarimtHeader title={t('general', 'General')} />
          {settings.isPending && <Loading />}
          {settings.error && (
            <ErrorState error={settings.error} retry={() => void settings.refetch()} />
          )}
        </>
      )}
    </PageContainer>
  );
};
