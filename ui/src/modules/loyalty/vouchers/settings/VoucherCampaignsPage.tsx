import { IconGiftCard, IconPlus } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsHeader, SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';
import { useVoucherGives } from '@/loyalty/vouchers/gives.ts';
import { useVoucherLabels, type VoucherCampaign } from '@/loyalty/vouchers/labels.ts';

/** What the campaign gives, when, how many vouchers it gave and used, in a few words. */
const useDetail = (campaigns: VoucherCampaign[]) => {
  const { t } = useTranslation('sales');
  const labels = useVoucherLabels();
  const dates = useDates();
  const gives = useVoucherGives(campaigns);

  const runs = (campaign: VoucherCampaign) => {
    const { startDate, endDate } = campaign;

    if (startDate && endDate) return `${dates.date(startDate)} – ${dates.date(endDate)}`;

    if (startDate) return t('voucher-runs-from', 'From {{date}}', { date: dates.date(startDate) });

    return endDate ? t('voucher-runs-until', 'Until {{date}}', { date: dates.date(endDate) }) : '';
  };

  return (campaign: VoucherCampaign) =>
    [
      gives(campaign),
      runs(campaign),
      t('voucher-given-used', '{{given}} given, {{used}} used', {
        given: campaign.issuedCount,
        used: campaign.usedCount,
      }),
      labels.campaignStatus[campaign.status],
    ]
      .filter(Boolean)
      .join(' · ');
};

/** `/sales/settings/loyalty/vouchers`: the voucher campaigns, each saying what its vouchers give. */
export const VoucherCampaignsPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('voucher.manage');
  const navigate = useNavigate();
  const campaigns = useQuery(orpc.voucherCampaigns.list.queryOptions({ input: { limit: 100 } }));
  const items = campaigns.data?.items ?? [];
  const detailOf = useDetail(items);
  const open = (id: string) => void navigate(paths.settingsVoucherCampaign(id));
  const add = canChange ? () => open('new') : undefined;

  const remove = useMutation(
    orpc.voucherCampaigns.remove.mutationOptions(
      useMutationHandlers([orpc.voucherCampaigns.key()]),
    ),
  );

  const rows = items.map((campaign) => ({
    id: campaign.id,
    title: campaign.title,
    detail: detailOf(campaign),
  }));

  return (
    <PageContainer>
      <SettingsHeader
        title={t('voucher-campaigns', 'Voucher campaigns')}
        icon={IconGiftCard}
        parent={{ label: t('loyalty', 'Loyalty') }}
        addLabel={t('add-campaign', 'Add campaign')}
        onAdd={add}
      />
      <SettingsTable
        tableId="sales_voucher_campaigns"
        rows={rows}
        count={t('campaign-count', '{{count}} campaigns', {
          count: rows.length,
          defaultValue_one: '{{count}} campaign',
        })}
        canChange={canChange}
        nameLabel={t('title', 'Title')}
        detailLabel={t('details', 'Details')}
        onOpen={open}
        // A campaign that gave vouchers, or that an assignment gives, goes to the trash instead.
        onRemove={(id) => remove.mutate({ ids: [id] })}
        loading={campaigns.isPending}
        error={campaigns.error}
        retry={() => void campaigns.refetch()}
        empty={
          <EmptyState
            icon={<IconGiftCard />}
            title={t('voucher-campaigns-none', 'No voucher campaigns yet')}
            description={t(
              'voucher-campaigns-hint',
              'A campaign says what its vouchers give their owners, on which sales, and for how long.',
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
