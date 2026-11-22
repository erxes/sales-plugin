import type { Client } from '@sales/api';
import { IconUserCircle, IconUsers } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import {
  Button,
  DateField,
  oneOf,
  PanelFormLayout,
  PanelFormRow,
  type TRecordDraftProps,
  toast,
} from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { Picker } from '~/components/Picker.tsx';
import { MembersPicker } from '~/components/pickers.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { endOfIsoDay, isoDayOf } from '~/lib/format.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { OwnerType } from '~/lib/types.ts';
import { useNow } from '~/lib/useNow.ts';
import { orpc } from '~/orpc.ts';
import { OWNER_TYPES, useLoyaltyLabels } from '@/loyalty/labels.ts';
import { Owner } from '@/loyalty/Owner.tsx';
import { useVoucherGives } from '@/loyalty/vouchers/gives.ts';
import type { VoucherCampaign } from '@/loyalty/vouchers/labels.ts';
import { ContactsPicker } from '@/pricing/fields.tsx';
import { VOUCHER_KEYS } from './voucherRecord.ts';

/** What an opener may start with: an owner's Loyalty tab names them. */
const Defaults = z
  .object({ campaignId: z.string(), ownerType: z.string(), ownerIds: z.array(z.string()) })
  .partial();

type Draft = {
  campaignId: string | null;
  ownerType: OwnerType;
  ownerIds: string[];
  endsAt: Date | null;
};

type Given = Awaited<ReturnType<Client['vouchers']['issue']>>;

/**
 * Why an active campaign gives no voucher now, as the API refuses it, or undefined while it
 * does. The API decides; this only marks the campaigns it would refuse.
 */
const useNotIssuing = () => {
  const { t } = useTranslation('sales');
  const now = useNow();

  return (campaign: VoucherCampaign) => {
    if (campaign.startDate && campaign.startDate.getTime() > now) {
      return t('voucher-not-started', 'It has not started yet');
    }

    if (campaign.endDate && campaign.endDate.getTime() < now) {
      return t('voucher-ended', 'It has ended');
    }

    return campaign.finishDateOfUse && campaign.finishDateOfUse.getTime() < now
      ? t('voucher-stopped-working', 'Its vouchers stopped working')
      : undefined;
  };
};

/** The active campaigns, those not giving now locked with why; the picked one says what it gives. */
const CampaignRow = ({
  value,
  error,
  onChange,
}: {
  value: string | null;
  error?: string;
  onChange: (campaignId: string | null) => void;
}) => {
  const { t } = useTranslation('sales');
  const notIssuing = useNotIssuing();

  const campaigns = useQuery(
    orpc.voucherCampaigns.list.queryOptions({ input: { status: 'active', limit: 100 } }),
  );

  const items = campaigns.data?.items ?? [];
  const gives = useVoucherGives(items);
  const picked = items.find((campaign) => campaign.id === value);
  const label = t('campaign', 'Campaign');

  return (
    <PanelFormRow
      label={label}
      icon={FIELD_ICONS.labels}
      required
      error={error}
      hint={picked && gives(picked)}
    >
      <Picker
        variant="outline"
        className="w-full"
        label={label}
        placeholder={t('voucher-pick-campaign', 'Pick a campaign')}
        loading={campaigns.isPending}
        options={items.map((campaign) => ({
          value: campaign.id,
          label: campaign.title,
          locked: notIssuing(campaign),
        }))}
        value={value}
        onChange={onChange}
      />
    </PanelFormRow>
  );
};

/** Whose vouchers: the type, then several customers, companies or team members. */
const OwnerRows = ({
  draft,
  error,
  set,
}: {
  draft: Draft;
  error?: string;
  set: (change: Partial<Draft>) => void;
}) => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const typeLabel = t('owner-type', 'Owner type');
  const label = t('owners', 'Owners');
  const empty = t('pick-owners', 'Pick who gets it');

  return (
    <>
      <PanelFormRow label={typeLabel} icon={IconUserCircle}>
        <Picker
          variant="outline"
          className="w-full"
          label={typeLabel}
          options={OWNER_TYPES.map((value) => ({ value, label: labels.ownerType[value] }))}
          value={draft.ownerType}
          onChange={(next) => {
            const ownerType = oneOf(OWNER_TYPES, next);

            // Owners of another type are other records: the picked ones go.
            if (ownerType && ownerType !== draft.ownerType) set({ ownerType, ownerIds: [] });
          }}
        />
      </PanelFormRow>
      <PanelFormRow label={label} icon={IconUsers} required error={error}>
        {draft.ownerType === 'user' ? (
          <MembersPicker
            variant="outline"
            className="w-full"
            label={label}
            empty={empty}
            value={draft.ownerIds}
            onChange={(ownerIds) => set({ ownerIds })}
          />
        ) : (
          <ContactsPicker
            kind={draft.ownerType}
            label={label}
            empty={empty}
            value={draft.ownerIds}
            onChange={(ownerIds) => set({ ownerIds })}
          />
        )}
      </PanelFormRow>
    </>
  );
};

/** The answer when someone got none: how many got one, and who didn't and why. */
const Refusals = ({ given, onDone }: { given: Given; onDone: () => void }) => {
  const { t } = useTranslation('sales');

  return (
    <div className="flex flex-1 flex-col gap-3 p-3 text-xs">
      <p className="text-sm font-medium">
        {given.issued.length
          ? t('voucher-given-count', '{{count}} vouchers given', {
              count: given.issued.length,
              defaultValue_one: '{{count}} voucher given',
            })
          : t('voucher-given-none', 'No voucher was given')}
      </p>
      <p className="text-muted-foreground">
        {t('voucher-refused-count', '{{count}} got none:', {
          count: given.refused.length,
          defaultValue_one: '{{count}} got none:',
        })}
      </p>
      <ul className="flex flex-col gap-2">
        {given.refused.map((row) => (
          <li key={`${row.ownerType}:${row.ownerId}`} className="flex flex-col gap-0.5">
            <span className="flex min-w-0">
              <Owner type={row.ownerType} id={row.ownerId} />
            </span>
            <span className="px-1 text-muted-foreground">{row.reason}</span>
          </li>
        ))}
      </ul>
      <Button size="sm" className="self-end" onClick={onDone}>
        {t('close', 'Close')}
      </Button>
    </div>
  );
};

/**
 * Gives the draft's vouchers. One given takes the draft's place; several close it, saying how
 * many; when anyone got none, `refused` holds the answer to show.
 */
const useGive = ({ onCreated, onCancel }: Pick<TRecordDraftProps, 'onCreated' | 'onCancel'>) => {
  const { t } = useTranslation('sales');
  const [refused, setRefused] = useState<Given | null>(null);
  const give = useMutation(orpc.vouchers.issue.mutationOptions(useMutationHandlers(VOUCHER_KEYS)));

  const answer = (given: Given) => {
    const [only] = given.issued;

    if (given.refused.length) {
      setRefused(given);
    } else if (only && given.issued.length === 1) {
      onCreated(only);
    } else {
      toast({
        title: t('voucher-given-count', '{{count}} vouchers given', {
          count: given.issued.length,
          defaultValue_one: '{{count}} voucher given',
        }),
      });
      onCancel();
    }
  };

  return {
    refused,
    saving: give.isPending,
    send: (draft: Draft, campaignId: string) =>
      give.mutate(
        { campaignId, ownerType: draft.ownerType, ownerIds: draft.ownerIds, endsAt: draft.endsAt },
        { onSuccess: answer },
      ),
  };
};

/**
 * "Give vouchers" in core's side panel: one voucher of a campaign to each picked owner, with an
 * end of its own if wanted. One given opens in the draft's place; several close it with how
 * many; anyone refused stays listed with why.
 */
export const VoucherNew = ({ defaults, onCreated, onCancel }: TRecordDraftProps) => {
  const { t } = useTranslation('sales');
  const start = Defaults.safeParse(defaults).data ?? {};

  const [draft, setDraft] = useState<Draft>({
    campaignId: start.campaignId ?? null,
    ownerType: oneOf(OWNER_TYPES, start.ownerType ?? null) ?? 'customer',
    ownerIds: start.ownerIds ?? [],
    endsAt: null,
  });

  const [submitted, setSubmitted] = useState(false);
  const set = (change: Partial<Draft>) => setDraft((current) => ({ ...current, ...change }));
  const give = useGive({ onCreated, onCancel });

  if (give.refused) return <Refusals given={give.refused} onDone={onCancel} />;

  const errors = {
    campaign:
      submitted && !draft.campaignId ? t('voucher-pick-campaign', 'Pick a campaign') : undefined,
    owners: submitted && !draft.ownerIds.length ? t('pick-owners', 'Pick who gets it') : undefined,
  };

  return (
    <form
      noValidate
      className="mx-auto flex min-h-0 w-full max-w-2xl flex-1 flex-col"
      onSubmit={(event) => {
        event.preventDefault();
        setSubmitted(true);

        if (draft.campaignId && draft.ownerIds.length) give.send(draft, draft.campaignId);
      }}
    >
      <PanelFormLayout
        onCancel={onCancel}
        saving={give.saving}
        saveLabel={t('voucher-give', 'Give')}
      >
        <CampaignRow
          value={draft.campaignId}
          error={errors.campaign}
          onChange={(campaignId) => set({ campaignId })}
        />
        <OwnerRows draft={draft} error={errors.owners} set={set} />
        <PanelFormRow
          label={t('voucher-ends', 'Ends')}
          icon={FIELD_ICONS.closeDate}
          hint={t('voucher-ends-hint', 'Empty: the campaign’s validity from today, else its end.')}
        >
          <DateField
            aria-label={t('voucher-ends', 'Ends')}
            placeholder={t('voucher-campaign-end', 'As the campaign says')}
            value={isoDayOf(draft.endsAt)}
            onSave={(day) => set({ endsAt: endOfIsoDay(day) })}
          />
        </PanelFormRow>
      </PanelFormLayout>
    </form>
  );
};
