import {
  IconAward,
  IconClock,
  IconCoins,
  IconHourglass,
  IconUserCircle,
} from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import {
  Badge,
  PanelField,
  PanelSection,
  Select,
  Skeleton,
  Spinner,
  type TRecordSlotProps,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { ErrorState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { LoyaltyAccount, LoyaltyBalance, LoyaltyWallet, TierProgress } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useLoyaltyLabels, usePoints } from '@/loyalty/labels.ts';
import { Owner } from '@/loyalty/Owner.tsx';
import { useAccount, useWallets } from './accountRecord.ts';
import { AdjustSection, FreezeSection } from './AccountForms.tsx';
import { TierProgressRow, useTierProgress } from './TierProgress.tsx';

const NO_TIER = 'none';

/** The panel header's title: the account number and, unless active, its status. */
export const AccountTitle = ({ contentId }: TRecordSlotProps) => {
  const labels = useLoyaltyLabels();
  const account = useAccount(contentId);

  if (account.isPending) return <Skeleton className="h-4 w-32" />;

  if (!account.data) return <span className="truncate">{account.error?.message}</span>;

  return (
    <span className="flex min-w-0 items-center gap-2">
      <span className="truncate tabular-nums">{account.data.number}</span>
      {account.data.status !== 'active' && (
        <Badge variant="warning">{labels.status[account.data.status]}</Badge>
      )}
    </span>
  );
};

/** The balance's tier, which a member who may set tiers changes in place. */
const TierField = ({
  account,
  balance,
  wallet,
}: {
  account: LoyaltyAccount;
  balance: LoyaltyBalance;
  wallet: LoyaltyWallet | undefined;
}) => {
  const { t } = useTranslation('sales');
  const me = useMe();

  const setTier = useMutation(
    orpc.loyaltyAccounts.setTier.mutationOptions(useMutationHandlers([orpc.loyaltyAccounts.key()])),
  );

  const tiers = (wallet?.tiers ?? []).filter(
    (tier) => !tier.deprecated || tier.key === balance.tier,
  );

  const editable = me.can('loyalty_account.set_tier') && !balance.archived && tiers.length > 0;

  if (!editable) {
    return (
      <Row icon={IconAward} label={t('tier', 'Tier')}>
        {balance.tierName}
      </Row>
    );
  }

  return (
    <PanelField label={t('tier', 'Tier')} icon={IconAward} cell={false}>
      <Select
        value={balance.tier ?? NO_TIER}
        disabled={setTier.isPending || account.status === 'closed'}
        onValueChange={(value) =>
          setTier.mutate({
            id: account.id,
            walletId: balance.walletId,
            tier: value === NO_TIER ? null : value,
          })
        }
      >
        <Select.Trigger variant="flush" aria-label={t('tier', 'Tier')}>
          <Select.Value />
        </Select.Trigger>
        <Select.Content>
          <Select.Item value={NO_TIER}>{t('no-tier', 'No tier')}</Select.Item>
          {tiers.map((tier) => (
            <Select.Item key={tier.key} value={tier.key}>
              {tier.name}
            </Select.Item>
          ))}
        </Select.Content>
      </Select>
    </PanelField>
  );
};

/**
 * One wallet's balance: spendable, held back, about to lapse, the tier and, when tiers follow
 * purchases, how far the next one is.
 */
const BalanceSection = ({
  account,
  balance,
  wallet,
  progress,
}: {
  account: LoyaltyAccount;
  balance: LoyaltyBalance;
  wallet: LoyaltyWallet | undefined;
  progress: TierProgress | undefined;
}) => {
  const { t } = useTranslation('sales');
  const dates = useDates();
  const formatPoints = usePoints();

  const title = balance.archived
    ? `${balance.walletName} (${t('archived', 'Archived')})`
    : balance.walletName;

  return (
    <PanelSection title={title}>
      <Row icon={IconCoins} label={t('balance', 'Balance')}>
        {formatPoints(balance.balance)}
      </Row>
      {balance.pending > 0 && (
        <Row icon={IconHourglass} label={t('pending', 'Pending')}>
          {formatPoints(balance.pending)}
        </Row>
      )}
      {balance.expiringSoon > 0 && (
        <Row icon={IconClock} label={t('expiring-soon', 'Expiring soon')}>
          {t('points-on-date', '{{points}} on {{date}}', {
            points: formatPoints(balance.expiringSoon),
            date: dates.date(balance.expiringAt),
          })}
        </Row>
      )}
      {(wallet?.tiers.length ?? 0) > 0 && (
        <TierField account={account} balance={balance} wallet={wallet} />
      )}
      {progress && <TierProgressRow progress={progress} />}
    </PanelSection>
  );
};

const Overview = ({ account }: { account: LoyaltyAccount }) => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const dates = useDates();

  return (
    <PanelSection title={t('account', 'Account')}>
      <Row icon={FIELD_ICONS.number} label={t('account-number', 'Account number')}>
        {account.number}
      </Row>
      <PanelField label={labels.ownerType[account.ownerType]} icon={IconUserCircle} cell={false}>
        <span className="flex min-h-7 min-w-0 items-center px-1">
          <Owner type={account.ownerType} id={account.ownerId} />
        </span>
      </PanelField>
      <Row icon={FIELD_ICONS.status} label={t('status', 'Status')}>
        {labels.status[account.status]}
      </Row>
      <Row icon={FIELD_ICONS.date} label={t('opened', 'Opened')}>
        {dates.date(account.createdAt)}
      </Row>
    </PanelSection>
  );
};

/** The Detail tab: the account, each wallet's balance and tier, then giving points and freezing. */
export const AccountDetail = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const account = useAccount(contentId);
  const wallets = new Map((useWallets().data ?? []).map((wallet) => [wallet.id, wallet]));
  const progress = useTierProgress(contentId);

  if (account.error) {
    return <ErrorState error={account.error} retry={() => void account.refetch()} />;
  }

  if (!account.data) return <Spinner area="lg" />;

  return (
    <>
      <Overview account={account.data} />
      {account.data.balances.length === 0 && (
        <p className="px-4 py-3 text-xs text-muted-foreground">
          {t('no-balances', 'No points in any wallet yet.')}
        </p>
      )}
      {account.data.balances.map((balance) => (
        <BalanceSection
          key={balance.walletId}
          account={account.data}
          balance={balance}
          wallet={wallets.get(balance.walletId)}
          progress={progress.get(balance.walletId)}
        />
      ))}
      <AdjustSection account={account.data} />
      <FreezeSection account={account.data} />
    </>
  );
};
