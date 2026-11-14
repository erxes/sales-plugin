import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ErrorState, Loading } from '../../components/States.tsx';
import { useMe } from '../../lib/me.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { EbarimtSettings } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { type Connection, ConnectionFields } from './ConnectionFields.tsx';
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

  return (
    <form
      className="flex max-w-3xl flex-col gap-8"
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
      <fieldset disabled={!me.can('ebarimt.manage')} className="flex flex-col gap-8">
        <ConnectionFields value={draft} onChange={set} onCompanyFound={set} />
        <section className="flex flex-col gap-3" aria-labelledby="ebarimt-merchant">
          <h2 id="ebarimt-merchant" className="text-sm font-semibold">
            {t('merchant-and-taxes', 'Merchant and taxes')}
          </h2>
          <ReceiptFields idPrefix="ebarimt" value={draft} onChange={set} />
        </section>
        <Button type="submit" className="self-start" disabled={save.isPending}>
          {save.isPending && <Spinner size="sm" />}
          {t('save', 'Save')}
        </Button>
      </fieldset>
    </form>
  );
};

/** The organisation's PosAPI connection and default receipt settings; eBarimt is off until saved. */
export const GeneralSettings = () => {
  const settings = useQuery(orpc.ebarimt.settings.queryOptions());

  if (settings.isPending) return <Loading />;

  if (settings.error) {
    return <ErrorState error={settings.error} retry={() => void settings.refetch()} />;
  }

  return <Editor key={settings.data?.updatedAt.toString() ?? 'new'} saved={settings.data} />;
};
