import { IconCoins, IconPlus } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, PageContainer } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { SettingsHeader, SettingsTable } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { orpc } from '~/orpc.ts';
import { useScoreCampaigns, useScoreLabels } from '../labels.ts';

/** `/sales/settings/loyalty/scores`: the score campaigns, in the order members set. */
export const ScoreCampaignsPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('loyalty_campaign.manage');
  const navigate = useNavigate();
  const labels = useScoreLabels();
  const campaigns = useScoreCampaigns();
  const open = (id: string) => void navigate(paths.settingsScoreCampaign(id));
  const add = canChange ? () => open('new') : undefined;

  const archive = useMutation(
    orpc.scoreCampaigns.archive.mutationOptions(useMutationHandlers([orpc.scoreCampaigns.key()])),
  );

  const rows = (campaigns.data?.items ?? []).map((campaign) => ({
    id: campaign.id,
    title: campaign.title,
    detail: [
      campaign.walletName,
      t('row-count', '{{count}} rows', {
        count: campaign.earnTable.rows.length,
        defaultValue_one: '{{count}} row',
      }),
      labels.status[campaign.status],
    ].join(' · '),
  }));

  return (
    <PageContainer>
      <SettingsHeader
        title={t('score-campaigns', 'Score campaigns')}
        icon={IconCoins}
        parent={{ label: t('loyalty', 'Loyalty') }}
        addLabel={t('add-campaign', 'Add campaign')}
        onAdd={add}
      />
      <SettingsTable
        tableId="sales_score_campaigns"
        rows={rows}
        count={t('campaign-count', '{{count}} campaigns', {
          count: rows.length,
          defaultValue_one: '{{count}} campaign',
        })}
        canChange={canChange}
        nameLabel={t('title', 'Title')}
        detailLabel={t('details', 'Details')}
        onOpen={open}
        // Archived, not deleted: the points it moved keep its name.
        onRemove={(id) => archive.mutate({ id })}
        loading={campaigns.isPending}
        error={campaigns.error}
        retry={() => void campaigns.refetch()}
        empty={
          <EmptyState
            icon={<IconCoins />}
            title={t('no-score-campaigns', 'No score campaigns yet')}
            description={t(
              'score-campaigns-hint',
              'A campaign says how many points a purchase earns in a wallet, and how orders pay with them.',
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
