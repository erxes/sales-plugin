import {
  IconAdjustmentsHorizontal,
  IconCoins,
  IconFilter,
  IconGiftCard,
  IconHourglass,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { type Control, useForm, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { SettingsPage } from '~/components/SettingsPage.tsx';
import { type SettingsTab, SettingsTabs } from '~/components/SettingsTabs.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import { client, orpc } from '~/orpc.ts';
import { COUPON_KINDS } from '@/loyalty/coupons/labels.ts';
import { type VoucherCampaign, VOUCHER_TYPES } from '@/loyalty/vouchers/labels.ts';
import {
  CAMPAIGN_FIELD_TABS,
  type CampaignDraft,
  campaignDraftOf,
  campaignInputOf,
} from './campaignDraft.ts';
import { CampaignSection, GivesSection } from './CampaignSections.tsx';
import {
  BuySection,
  LimitsSection,
  RestrictionsSection,
  ValiditySection,
} from './TermsSections.tsx';

const useSchema = () => {
  const { t } = useTranslation('sales');
  const whole = t('whole-number', 'A whole number, 1 or more');
  const wholeOrEmpty = z.number(whole).int(whole).min(1, whole).nullable();
  const points = t('voucher-whole-points', 'A whole number of points');

  return z
    .object({
      title: z.string().trim().min(1, t('title-needed', 'A title is needed')),
      voucherType: z.enum(VOUCHER_TYPES),
      kind: z.enum(COUPON_KINDS),
      value: z.number().nullable(),
      bonusProductId: z.string().nullable(),
      bonusCount: z.number().nullable(),
      startDate: z.date().nullable(),
      endDate: z.date().nullable(),
      finishDateOfUse: z.date().nullable(),
      ownerLimit: wholeOrEmpty,
      validityCount: wholeOrEmpty,
      buyScore: z.number(points).int(points).min(0, points).nullable(),
      buyWalletId: z.string().nullable(),
    })
    .superRefine((draft, context) => {
      const refuse = (path: string, message: string) =>
        context.addIssue({ code: 'custom', path: [path], message });

      if (draft.voucherType === 'discount' && !(draft.value && draft.value > 0)) {
        refuse('value', t('voucher-value-needed', 'How much it takes off'));
      }

      if (
        draft.voucherType === 'discount' &&
        draft.kind === 'percent' &&
        (draft.value ?? 0) > 100
      ) {
        refuse('value', t('voucher-percent-max', 'At most 100%'));
      }

      if (draft.voucherType === 'bonus' && !draft.bonusProductId) {
        refuse('bonusProductId', t('voucher-product-needed', 'Pick the product it gives'));
      }

      if (
        draft.voucherType === 'bonus' &&
        !(Number.isInteger(draft.bonusCount) && (draft.bonusCount ?? 0) >= 1)
      ) {
        refuse('bonusCount', whole);
      }

      if (draft.startDate && draft.endDate && draft.endDate < draft.startDate) {
        refuse('endDate', t('end-after-start', 'The end comes after the start'));
      }

      if (draft.endDate && draft.finishDateOfUse && draft.finishDateOfUse < draft.endDate) {
        refuse(
          'finishDateOfUse',
          t('voucher-use-after-end', 'Vouchers work at least until the end date'),
        );
      }

      if (draft.buyScore !== null && !draft.buyWalletId) {
        refuse('buyWalletId', t('voucher-wallet-needed', 'Pick the wallet the points come from'));
      }
    });
};

type CampaignTab = (typeof CAMPAIGN_FIELD_TABS)[keyof CampaignDraft];

/**
 * The campaign's tabs, in the order one is set up. A bonus voucher gives its product on any
 * sale, so it has no restrictions.
 */
const useCampaignTabs = ({
  control,
  currency,
  given,
}: {
  control: Control<CampaignDraft>;
  currency: string;
  given: number;
}) => {
  const { t } = useTranslation('sales');
  const voucherType = useWatch({ control, name: 'voucherType' });

  const restrictions: SettingsTab<CampaignTab> = {
    value: 'restrictions',
    label: t('restrictions', 'Restrictions'),
    icon: IconFilter,
    content: <RestrictionsSection currency={currency} />,
  };

  const tabs: [SettingsTab<CampaignTab>, ...SettingsTab<CampaignTab>[]] = [
    {
      value: 'campaign',
      label: t('campaign', 'Campaign'),
      icon: IconAdjustmentsHorizontal,
      content: <CampaignSection />,
    },
    {
      value: 'gives',
      label: t('voucher-gives', 'What it gives'),
      icon: IconGiftCard,
      content: <GivesSection currency={currency} given={given} />,
    },
    ...(voucherType === 'bonus' ? [] : [restrictions]),
    {
      value: 'limits',
      label: t('voucher-limits-tab', 'Limits and validity'),
      icon: IconHourglass,
      content: (
        <>
          <LimitsSection />
          <ValiditySection />
        </>
      ),
    },
    {
      value: 'buy',
      label: t('voucher-buy', 'Buying with points'),
      icon: IconCoins,
      content: <BuySection />,
    },
  ];

  return tabs;
};

const CampaignForm = ({
  campaign,
  canChange,
  currency,
}: {
  campaign?: VoucherCampaign;
  canChange: boolean;
  currency: string;
}) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();

  const form = useForm<CampaignDraft>({
    defaultValues: campaignDraftOf(campaign, currency),
    resolver: checkWith(useSchema()),
  });

  const save = useMutation({
    ...useMutationHandlers(
      [orpc.voucherCampaigns.key()],
      () => void navigate(paths.settingsVoucherCampaigns),
    ),
    mutationFn: (draft: CampaignDraft) => {
      const input = campaignInputOf(draft, currency);

      return campaign
        ? client.voucherCampaigns.update({ id: campaign.id, ...input })
        : client.voucherCampaigns.create(input);
    },
  });

  const tabs = useCampaignTabs({
    control: form.control,
    currency,
    given: campaign?.issuedCount ?? 0,
  });

  return (
    <SettingsTabs
      label={campaign?.title ?? t('voucher-campaign-new', 'New voucher campaign')}
      form={form}
      canChange={canChange}
      isNew={!campaign}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
      fieldTabs={CAMPAIGN_FIELD_TABS}
      tabs={tabs}
    />
  );
};

/** `/sales/settings/loyalty/vouchers/:id` (`new` for a blank one): a voucher campaign. */
export const VoucherCampaignPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('voucher.manage');
  const currency = useOrgCurrency();

  const campaign = useQuery({
    ...orpc.voucherCampaigns.get.queryOptions({ input: { id } }),
    enabled: id !== 'new',
  });

  const query =
    id === 'new' ? { isPending: !currency, error: null, refetch: () => undefined } : campaign;

  return (
    <SettingsPage
      parent={{
        label: t('voucher-campaigns', 'Voucher campaigns'),
        to: paths.settingsVoucherCampaigns,
        icon: IconGiftCard,
      }}
      title={
        campaign.data ? campaign.data.title : t('voucher-campaign-new', 'New voucher campaign')
      }
      query={query}
      tabbed={Boolean(currency) && (id === 'new' || Boolean(campaign.data))}
    >
      {currency && (id === 'new' || campaign.data) ? (
        <CampaignForm
          key={campaign.data?.updatedAt.toString() ?? 'new'}
          campaign={campaign.data}
          canChange={canChange}
          currency={currency}
        />
      ) : (
        <EmptyState icon={<IconGiftCard />} title={t('not-found', 'Not found')} />
      )}
    </SettingsPage>
  );
};
