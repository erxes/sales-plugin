import {
  IconAdjustmentsHorizontal,
  IconArchive,
  IconArchiveOff,
  IconCalendarRepeat,
  IconCoins,
  IconStairsUp,
  IconWallet,
} from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Badge, Button, useConfirm } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { SettingsPage } from '~/components/SettingsPage.tsx';
import { SettingsTabs } from '~/components/SettingsTabs.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { checkWith } from '~/lib/formCheck.ts';
import { useMe } from '~/lib/me.ts';
import { useMutationHandlers } from '~/lib/mutations.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import type { LoyaltyWallet } from '~/lib/types.ts';
import { client, orpc } from '~/orpc.ts';
import { GeneralSection } from './GeneralSection.tsx';
import { PointsSection } from './PointsSection.tsx';
import { SpendSection } from './SpendSection.tsx';
import { TiersSection } from './TiersSection.tsx';
import { TimeSection } from './TimeSection.tsx';
import {
  updateInputOf,
  WALLET_FIELD_TABS,
  type WalletDraft,
  walletDraftOf,
  walletInputOf,
  walletRules,
} from './walletDraft.ts';

/**
 * Archives the wallet, asking first, or restores an archived one. An archived wallet stops
 * earning and spending; its balances stay and come back on restore.
 */
const ArchiveWallet = ({ wallet }: { wallet: LoyaltyWallet }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const handlers = useMutationHandlers([orpc.loyaltyWallets.key(), orpc.loyaltyAccounts.key()]);
  const archive = useMutation(orpc.loyaltyWallets.archive.mutationOptions(handlers));
  const restore = useMutation(orpc.loyaltyWallets.restore.mutationOptions(handlers));

  if (wallet.archivedAt) {
    return (
      <>
        <Badge variant="secondary">{t('archived', 'Archived')}</Badge>
        <Button
          variant="ghost"
          disabled={restore.isPending}
          onClick={() => restore.mutate({ id: wallet.id })}
        >
          <IconArchiveOff />
          {t('restore', 'Restore')}
        </Button>
      </>
    );
  }

  return (
    <Button
      variant="ghost"
      disabled={archive.isPending}
      onClick={() =>
        void confirm({
          message: t('archive-wallet-confirm', 'Archive {{name}}?', { name: wallet.name }),
          options: {
            description: t(
              'archive-wallet-hint',
              'An archived wallet stops earning and spending. Balances stay.',
            ),
          },
        }).then(() => archive.mutate({ id: wallet.id }))
      }
    >
      <IconArchive />
      {t('archive', 'Archive')}
    </Button>
  );
};

const WalletForm = ({
  wallet,
  canChange,
  currency,
}: {
  wallet?: LoyaltyWallet;
  canChange: boolean;
  currency: string;
}) => {
  const { t } = useTranslation('sales');
  const navigate = useNavigate();

  const form = useForm<WalletDraft>({
    defaultValues: walletDraftOf(wallet, currency),
    resolver: checkWith(walletRules(t)),
  });

  const save = useMutation({
    ...useMutationHandlers(
      [orpc.loyaltyWallets.key()],
      () => void navigate(paths.settingsLoyaltyWallets),
    ),
    mutationFn: (draft: WalletDraft) => {
      const input = walletInputOf(draft, currency);

      return wallet
        ? client.loyaltyWallets.update(updateInputOf(wallet.id, input))
        : client.loyaltyWallets.create(input);
    },
  });

  return (
    <SettingsTabs
      label={wallet?.name ?? t('new-wallet', 'New wallet')}
      form={form}
      canChange={canChange}
      isNew={!wallet}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
      fieldTabs={WALLET_FIELD_TABS}
      tabs={[
        {
          value: 'general',
          label: t('general', 'General'),
          icon: IconAdjustmentsHorizontal,
          content: <GeneralSection isNew={!wallet} />,
        },
        {
          value: 'points',
          label: t('points-worth', 'Points'),
          icon: IconCoins,
          content: (
            <>
              <PointsSection currency={currency} />
              <SpendSection />
            </>
          ),
        },
        {
          value: 'tiers',
          label: t('tiers', 'Tiers'),
          icon: IconStairsUp,
          content: <TiersSection wallet={wallet} currency={currency} />,
        },
        {
          value: 'time',
          label: t('time', 'Time'),
          icon: IconCalendarRepeat,
          content: <TimeSection wallet={wallet} />,
        },
      ]}
    />
  );
};

/** `/sales/settings/loyalty/wallets/:id` (`new` for a blank one): one wallet's settings. */
export const WalletPage = () => {
  const { t } = useTranslation('sales');
  const { id = 'new' } = useParams();
  const canChange = useMe().can('loyalty_wallet.manage');
  const currency = useOrgCurrency();
  const wallets = useQuery(orpc.loyaltyWallets.list.queryOptions({ input: {} }));
  const wallet = wallets.data?.find((each) => each.id === id);

  const found = id === 'new' || wallet !== undefined;

  return (
    <SettingsPage
      parent={{
        label: t('wallets', 'Wallets'),
        to: paths.settingsLoyaltyWallets,
        icon: IconWallet,
      }}
      title={wallet?.name ?? t('new-wallet', 'New wallet')}
      actions={wallet && canChange && <ArchiveWallet wallet={wallet} />}
      query={wallets}
      tabbed={Boolean(currency) && found}
    >
      {!currency ? null : found ? (
        <WalletForm
          key={wallet?.updatedAt.toString() ?? 'new'}
          wallet={wallet}
          canChange={canChange}
          currency={currency}
        />
      ) : (
        <EmptyState icon={<IconWallet />} title={t('not-found', 'Not found')} />
      )}
    </SettingsPage>
  );
};
