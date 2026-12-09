import {
  IconAdjustmentsHorizontal,
  IconBarcode,
  IconFilter,
  IconPercentage,
  IconTicket,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { z } from 'zod';
import { SettingsPage } from '~/components/SettingsPage.tsx';
import { SettingsTabs } from '~/components/SettingsTabs.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import { client, orpc } from '~/orpc.ts';
import type { CouponCampaign } from '@/loyalty/coupons/labels.ts';
import {
  CAMPAIGN_FIELD_TABS,
  type CampaignDraft,
  campaignDraftOf,
  campaignInputOf,
} from './campaignDraft.ts';
import { CampaignSection, DiscountSection, RestrictionsSection } from './CampaignSections.tsx';
import { CodesSection } from './CodesSection.tsx';

const whole = (message: string) => z.number(message).int(message).min(1, message);

const useSchema = () => {
  const { t } = useTranslation('sales');

  return z
    .object({
      title: z.string().trim().min(1, t('title-needed', 'A title is needed')),
      startDate: z.date(t('date-needed', 'Pick a day')),
      endDate: z.date(t('date-needed', 'Pick a day')),
      value: z.number(t('coupon-value-needed', 'How much it takes off')).min(0),
      size: whole(t('whole-number', 'A whole number, 1 or more')),
      codeLength: whole(t('whole-number', 'A whole number, 1 or more')),
      usageLimit: whole(t('whole-number', 'A whole number, 1 or more')),
      buyScore: whole(t('whole-number', 'A whole number, 1 or more')).nullable(),
    })
    .refine((draft) => draft.endDate >= draft.startDate, {
      path: ['endDate'],
      message: t('end-after-start', 'The end comes after the start'),
    });
};

const CampaignForm = ({
  campaign,
  canChange,
  currency,
}: {
  campaign?: CouponCampaign;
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
      [orpc.couponCampaigns.key()],
      () => void navigate(paths.settingsCouponCampaigns),
    ),
    mutationFn: (draft: CampaignDraft) => {
      const input = campaignInputOf(draft, currency);

      return campaign
        ? client.couponCampaigns.update({ id: campaign.id, ...input })
        : client.couponCampaigns.create(input);
    },
  });

  return (
    <SettingsTabs
      label={campaign?.title ?? t('new-coupon-campaign', 'New coupon campaign')}
      form={form}
      canChange={canChange}
      isNew={!campaign}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
      fieldTabs={CAMPAIGN_FIELD_TABS}
      tabs={[
        {
          value: 'campaign',
          label: t('campaign', 'Campaign'),
          icon: IconAdjustmentsHorizontal,
          content: <CampaignSection />,
        },
        {
          value: 'discount',
          label: t('discount', 'Discount'),
          icon: IconPercentage,
          content: <DiscountSection currency={currency} />,
        },
        {
          value: 'restrictions',
          label: t('restrictions', 'Restrictions'),
          icon: IconFilter,
          content: <RestrictionsSection currency={currency} />,
        },
        {
          value: 'codes',
          label: t('codes', 'Codes'),
          icon: IconBarcode,
          content: <CodesSection />,
        },
      ]}
    />
  );
};

/** `/sales/settings/loyalty/coupons/:id` (`new` for a blank one): a coupon campaign. */
export const CampaignPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('coupon.manage');
  const currency = useOrgCurrency();

  const campaign = useQuery({
    ...orpc.couponCampaigns.get.queryOptions({ input: { id } }),
    enabled: id !== 'new',
  });

  const query =
    id === 'new' ? { isPending: !currency, error: null, refetch: () => undefined } : campaign;

  return (
    <SettingsPage
      parent={{
        label: t('coupon-campaigns', 'Coupon campaigns'),
        to: paths.settingsCouponCampaigns,
        icon: IconTicket,
      }}
      title={campaign.data ? campaign.data.title : t('new-coupon-campaign', 'New coupon campaign')}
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
        <EmptyState icon={<IconTicket />} title={t('not-found', 'Not found')} />
      )}
    </SettingsPage>
  );
};
