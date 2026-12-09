import {
  IconAdjustmentsHorizontal,
  IconCoins,
  IconFilter,
  IconMapPin,
  IconTable,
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
import type { ScoreCampaign } from '@/loyalty/scores/labels.ts';
import {
  CAMPAIGN_FIELD_TABS,
  type CampaignDraft,
  campaignDraftOf,
  campaignInputOf,
} from './campaignDraft.ts';
import { EarnTableSection, GeneralSection, RestrictionsSection } from './CampaignSections.tsx';
import { useRuleSchema } from './dealRuleDraft.ts';
import { EarnPlacesSection } from './EarnPlacesSection.tsx';

const useSchema = () => {
  const { t } = useTranslation('sales');
  const rule = useRuleSchema('points');

  return z.object({
    title: z.string().trim().min(1, t('title-needed', 'A title is needed')),
    programId: z
      .string(t('program-needed', 'Pick a programme'))
      .min(1, t('program-needed', 'Pick a programme')),
    moneyPerPoint: z
      .number()
      .positive(t('money-per-point-above-zero', 'More than zero, or empty'))
      .nullable(),
    rows: z.array(
      z.object({ name: z.string().trim().min(1, t('name-needed', 'A name is needed')) }),
    ),
    rules: z.array(rule),
  });
};

const ScoreCampaignForm = ({
  campaign,
  canChange,
  currency,
}: {
  campaign?: ScoreCampaign;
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
      [orpc.scoreCampaigns.key()],
      () => void navigate(paths.settingsScoreCampaigns),
    ),
    mutationFn: (draft: CampaignDraft) => {
      const input = campaignInputOf(draft, currency);

      return campaign
        ? client.scoreCampaigns.update({ id: campaign.id, ...input })
        : client.scoreCampaigns.create(input);
    },
  });

  return (
    <SettingsTabs
      label={campaign?.title ?? t('new-score-campaign', 'New score campaign')}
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
          content: <GeneralSection />,
        },
        {
          value: 'places',
          label: t('where-it-earns-title', 'Where it earns'),
          icon: IconMapPin,
          content: (
            <EarnPlacesSection campaign={campaign} currency={currency} canChange={canChange} />
          ),
        },
        {
          value: 'earning',
          label: t('earning-table', 'Earning table'),
          icon: IconTable,
          content: <EarnTableSection currency={currency} canChange={canChange} />,
        },
        {
          value: 'restrictions',
          label: t('restrictions', 'Restrictions'),
          icon: IconFilter,
          content: <RestrictionsSection />,
        },
      ]}
    />
  );
};

/** `/sales/settings/loyalty/scores/:id` (`new` for a blank one): a score campaign. */
export const ScoreCampaignPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('loyalty_campaign.manage');
  const currency = useOrgCurrency();

  const campaign = useQuery({
    ...orpc.scoreCampaigns.get.queryOptions({ input: { id } }),
    enabled: id !== 'new',
  });

  const query =
    id === 'new' ? { isPending: !currency, error: null, refetch: () => undefined } : campaign;

  return (
    <SettingsPage
      parent={{
        label: t('score-campaigns', 'Score campaigns'),
        to: paths.settingsScoreCampaigns,
        icon: IconCoins,
      }}
      title={campaign.data ? campaign.data.title : t('new-score-campaign', 'New score campaign')}
      query={query}
      tabbed={Boolean(currency) && (id === 'new' || Boolean(campaign.data))}
    >
      {currency && (id === 'new' || campaign.data) ? (
        <ScoreCampaignForm
          key={campaign.data?.updatedAt.toString() ?? 'new'}
          campaign={campaign.data}
          canChange={canChange}
          currency={currency}
        />
      ) : (
        <EmptyState icon={<IconCoins />} title={t('not-found', 'Not found')} />
      )}
    </SettingsPage>
  );
};
