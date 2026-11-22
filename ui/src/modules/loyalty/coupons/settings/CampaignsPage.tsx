import { IconPlus, IconTicket } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PageContainer, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsHeader, SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import { orpc } from '~/orpc.ts';
import { type CouponCampaign, useCouponLabels } from '@/loyalty/coupons/labels.ts';

/** What the campaign gives and when, in a few words. */
const useDetail = () => {
  const labels = useCouponLabels();
  const dates = useDates();
  const money = useMoney();
  const currency = useOrgCurrency() ?? '';

  return (campaign: CouponCampaign) =>
    [
      campaign.kind === 'percent'
        ? `−${String(campaign.value)}%`
        : `−${money(campaign.value, currency)}`,
      `${dates.date(campaign.startDate)} – ${dates.date(campaign.endDate)}`,
      labels.campaignStatus[campaign.status],
    ].join(' · ');
};

/** `/sales/settings/loyalty/coupons`: the coupon campaigns, each making its own codes. */
export const CampaignsPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('coupon.manage');
  const navigate = useNavigate();
  const detailOf = useDetail();
  const campaigns = useQuery(orpc.couponCampaigns.list.queryOptions({ input: { limit: 100 } }));
  const open = (id: string) => void navigate(paths.settingsCouponCampaign(id));
  const add = canChange ? () => open('new') : undefined;

  const remove = useMutation(
    orpc.couponCampaigns.remove.mutationOptions(
      useMutationHandlers([orpc.couponCampaigns.key(), orpc.coupons.key()]),
    ),
  );

  const rows = (campaigns.data?.items ?? []).map((campaign) => ({
    id: campaign.id,
    title: campaign.title,
    detail: detailOf(campaign),
  }));

  return (
    <PageContainer>
      <SettingsHeader
        title={t('coupon-campaigns', 'Coupon campaigns')}
        icon={IconTicket}
        parent={{ label: t('loyalty', 'Loyalty') }}
        addLabel={t('add-campaign', 'Add campaign')}
        onAdd={add}
      />
      <SettingsTable
        tableId="sales_coupon_campaigns"
        rows={rows}
        count={t('campaign-count', '{{count}} campaigns', {
          count: rows.length,
          defaultValue_one: '{{count}} campaign',
        })}
        canChange={canChange}
        nameLabel={t('title', 'Title')}
        detailLabel={t('details', 'Details')}
        onOpen={open}
        // A campaign that made codes goes to the trash, so their history stays.
        onRemove={(id) => remove.mutate({ ids: [id] })}
        loading={campaigns.isPending}
        error={campaigns.error}
        retry={() => void campaigns.refetch()}
        empty={
          <EmptyState
            icon={<IconTicket />}
            title={t('no-coupon-campaigns', 'No coupon campaigns yet')}
            description={t(
              'coupon-campaigns-hint',
              'A campaign says what its codes take off a sale, which sales they work on, and how many codes it makes.',
            )}
            action={
              add && (
                <Button onClick={add}>
                  <IconPlus />
                  {t('add-campaign', 'Add campaign')}
                </Button>
              )
            }
          />
        }
      />
    </PageContainer>
  );
};
