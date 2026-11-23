import { useQuery } from '@tanstack/react-query';
import { useFormContext, useWatch } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { Picker } from '~/components/Picker.tsx';
import {
  DaySetting,
  FieldGrid,
  NumberSetting,
  SettingField,
  TextSetting,
} from '~/components/SettingsFields.tsx';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { orpc } from '~/orpc.ts';
import { isOneOf } from '@/ebarimt/labels.ts';
import { useWallets } from '@/loyalty/record/accountRecord.ts';
import type { AssignmentDraft } from './assignmentDraft.ts';
import { ASSIGNMENT_REWARDS, ASSIGNMENT_SCHEDULES, useAssignmentLabels } from './labels.ts';

export const GeneralSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<AssignmentDraft>();

  return (
    <SettingsSection
      title={t('assignment', 'Assignment')}
      description={t('assignment-hint', 'A reward given to a list of owners, each once.')}
    >
      <TextSetting control={control} name="title" label={t('title', 'Title')} />
      <TextSetting
        control={control}
        name="description"
        label={t('description', 'Description')}
        description={t('assignment-description-hint', 'Each points entry it makes shows it.')}
        multiline
      />
    </SettingsSection>
  );
};

/**
 * The live wallets holding the owners' type; `tiered` keeps those with tiers an assignment may
 * give, leaving out tiers that follow purchases.
 */
const WalletSetting = ({ tiered }: { tiered: boolean }) => {
  const { t } = useTranslation('sales');
  const { control, setValue } = useFormContext<AssignmentDraft>();
  const ownerType = useWatch({ control, name: 'ownerType' });

  const wallets = (useWallets().data ?? []).filter(
    (wallet) =>
      !wallet.archivedAt &&
      wallet.ownerType === ownerType &&
      (!tiered || (wallet.tiers.length > 0 && !wallet.tierMeasure)),
  );

  return (
    <SettingField control={control} name="walletId" label={t('wallet', 'Wallet')}>
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={t('wallet', 'Wallet')}
          placeholder={t('pick-wallet', 'Pick a wallet')}
          options={wallets.map((wallet) => ({ value: wallet.id, label: wallet.name }))}
          value={field.value}
          onChange={(next) => {
            field.onChange(next);
            setValue('tier', null);
          }}
        />
      )}
    </SettingField>
  );
};

const TierSetting = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<AssignmentDraft>();
  const walletId = useWatch({ control, name: 'walletId' });
  const wallet = (useWallets().data ?? []).find((each) => each.id === walletId);

  return (
    <SettingField
      control={control}
      name="tier"
      label={t('tier', 'Tier')}
      description={t('assignment-tier-hint', 'Owners in a higher tier keep theirs.')}
    >
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={t('tier', 'Tier')}
          placeholder={t('pick-tier', 'Pick a tier')}
          options={(wallet?.tiers ?? [])
            .filter((tier) => !tier.deprecated || tier.key === field.value)
            .map((tier) => ({ value: tier.key, label: tier.name }))}
          value={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

/** Running campaigns that make a code for each owner: one shared code can't be given. */
const CouponCampaignSetting = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<AssignmentDraft>();
  const campaigns = useQuery(orpc.couponCampaigns.list.queryOptions({ input: { limit: 100 } }));

  return (
    <SettingField
      control={control}
      name="couponCampaignId"
      label={t('coupon-campaign', 'Coupon campaign')}
      description={t('assignment-coupon-hint', 'Each owner gets a new code only their sales use.')}
    >
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={t('coupon-campaign', 'Coupon campaign')}
          placeholder={t('pick-coupon-campaign', 'Pick a coupon campaign')}
          loading={campaigns.isPending}
          options={(campaigns.data?.items ?? [])
            .filter(
              (campaign) =>
                (campaign.status === 'active' && !campaign.codeRule.staticCode) ||
                campaign.id === field.value,
            )
            .map((campaign) => ({ value: campaign.id, label: campaign.title }))}
          value={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

/** Running campaigns whose vouchers each owner gets one of, within the campaign's limit. */
const VoucherCampaignSetting = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<AssignmentDraft>();
  const campaigns = useQuery(orpc.voucherCampaigns.list.queryOptions({ input: { limit: 100 } }));

  return (
    <SettingField
      control={control}
      name="voucherCampaignId"
      label={t('voucher-campaign', 'Voucher campaign')}
      description={t(
        'voucher-assignment-hint',
        'Each owner gets one voucher; those at the campaign’s limit are skipped.',
      )}
    >
      {(field) => (
        <Picker
          variant="outline"
          className="w-full"
          label={t('voucher-campaign', 'Voucher campaign')}
          placeholder={t('voucher-pick-campaign', 'Pick a campaign')}
          loading={campaigns.isPending}
          options={(campaigns.data?.items ?? [])
            .filter((campaign) => campaign.status === 'active' || campaign.id === field.value)
            .map((campaign) => ({ value: campaign.id, label: campaign.title }))}
          value={field.value}
          onChange={field.onChange}
        />
      )}
    </SettingField>
  );
};

/** Where the reward comes from: a coupon or voucher campaign, else a wallet. */
const RewardSource = ({ reward }: { reward: AssignmentDraft['reward'] }) => {
  if (reward === 'coupon') return <CouponCampaignSetting />;

  if (reward === 'voucher') return <VoucherCampaignSetting />;

  return <WalletSetting tiered={reward === 'tier'} />;
};

/** What each owner gets: points into a wallet, their own coupon code, a voucher, or a tier. */
export const RewardSection = ({ locked }: { locked: boolean }) => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<AssignmentDraft>();
  const labels = useAssignmentLabels();
  const reward = useWatch({ control, name: 'reward' });

  return (
    <SettingsSection
      title={t('reward', 'Reward')}
      description={
        locked
          ? t('assignment-reward-locked', 'It has reached owners, so its reward stays.')
          : t('assignment-reward-hint', 'What each owner gets.')
      }
    >
      <fieldset disabled={locked} className="flex min-w-0 flex-col gap-4">
        <FieldGrid>
          <SettingField control={control} name="reward" label={t('reward', 'Reward')}>
            {(field) => (
              <Picker
                variant="outline"
                className="w-full"
                label={t('reward', 'Reward')}
                options={ASSIGNMENT_REWARDS.map((value) => ({
                  value,
                  label: labels.reward[value],
                }))}
                value={field.value}
                onChange={(next) => isOneOf(ASSIGNMENT_REWARDS, next) && field.onChange(next)}
              />
            )}
          </SettingField>
          <RewardSource reward={reward} />
        </FieldGrid>
        {reward === 'points' && (
          <FieldGrid>
            <NumberSetting
              control={control}
              name="points"
              label={t('points', 'Points')}
              min={0}
              step="any"
            />
          </FieldGrid>
        )}
        {reward === 'tier' && (
          <FieldGrid>
            <TierSetting />
          </FieldGrid>
        )}
      </fieldset>
    </SettingsSection>
  );
};

/** When it runs: once, or daily for a segment's newcomers until a day. */
export const ScheduleSection = () => {
  const { t } = useTranslation('sales');
  const { control } = useFormContext<AssignmentDraft>();
  const labels = useAssignmentLabels();
  const [schedule, audience] = useWatch({ control, name: ['schedule', 'audience'] });
  const schedules = audience === 'segment' ? ASSIGNMENT_SCHEDULES : (['once'] as const);

  return (
    <SettingsSection
      title={t('schedule', 'Schedule')}
      description={t(
        'assignment-schedule-hint',
        'Nothing runs until it is active. A daily one reaches whoever joined the segment since.',
      )}
    >
      <FieldGrid columns={3}>
        <SettingField control={control} name="schedule" label={t('assignment-runs', 'Runs')}>
          {(field) => (
            <Picker
              variant="outline"
              className="w-full"
              label={t('assignment-runs', 'Runs')}
              options={schedules.map((value) => ({ value, label: labels.schedule[value] }))}
              value={field.value}
              onChange={(next) => isOneOf(ASSIGNMENT_SCHEDULES, next) && field.onChange(next)}
            />
          )}
        </SettingField>
        <DaySetting
          control={control}
          name="runAt"
          label={
            schedule === 'once'
              ? t('assignment-run-on', 'Runs on')
              : t('assignment-first-run', 'First run')
          }
          description={t('assignment-run-on-hint', 'Empty: as soon as it is active.')}
        />
        {schedule === 'daily' && (
          <DaySetting
            control={control}
            name="endsAt"
            label={t('assignment-stops-on', 'Stops on')}
            description={t('assignment-stops-on-hint', 'Empty: until it is paused or archived.')}
          />
        )}
      </FieldGrid>
    </SettingsSection>
  );
};
