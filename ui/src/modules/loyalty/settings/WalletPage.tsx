import { IconArchive, IconArchiveOff, IconWallet } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, useConfirm } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { useNavigate, useParams } from 'react-router-dom';
import { SettingsForm, SettingsPage, SettingsSection } from '~/components/SettingsPage.tsx';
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
  type WalletDraft,
  walletDraftOf,
  walletInputOf,
  walletRules,
} from './walletDraft.ts';

/** An archived wallet stops earning and spending; its balances stay and come back on restore. */
const ArchiveSection = ({ wallet }: { wallet: LoyaltyWallet }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const handlers = useMutationHandlers([orpc.loyaltyWallets.key(), orpc.loyaltyAccounts.key()]);
  const archive = useMutation(orpc.loyaltyWallets.archive.mutationOptions(handlers));
  const restore = useMutation(orpc.loyaltyWallets.restore.mutationOptions(handlers));

  return (
    <SettingsSection
      title={wallet.archivedAt ? t('archived', 'Archived') : t('archive', 'Archive')}
      description={t(
        'archive-wallet-hint',
        'An archived wallet stops earning and spending. Balances stay.',
      )}
    >
      {wallet.archivedAt ? (
        <Button type="button" variant="secondary" onClick={() => restore.mutate({ id: wallet.id })}>
          <IconArchiveOff />
          {t('restore', 'Restore')}
        </Button>
      ) : (
        <Button
          type="button"
          variant="secondary"
          onClick={() =>
            void confirm({
              message: t('archive-wallet-confirm', 'Archive {{name}}?', { name: wallet.name }),
            }).then(() => archive.mutate({ id: wallet.id }))
          }
        >
          <IconArchive />
          {t('archive', 'Archive')}
        </Button>
      )}
    </SettingsSection>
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
    <SettingsForm
      form={form}
      canChange={canChange}
      isNew={!wallet}
      saving={save.isPending}
      onSave={(values) => save.mutate(values)}
    >
      <GeneralSection isNew={!wallet} />
      <PointsSection currency={currency} />
      <SpendSection />
      <TiersSection wallet={wallet} currency={currency} />
      <TimeSection wallet={wallet} />
    </SettingsForm>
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

  return (
    <SettingsPage
      parent={{
        label: t('wallets', 'Wallets'),
        to: paths.settingsLoyaltyWallets,
        icon: IconWallet,
      }}
      title={wallet?.name ?? t('new-wallet', 'New wallet')}
      query={wallets}
    >
      {!currency ? null : id === 'new' || wallet ? (
        <>
          <WalletForm
            key={wallet?.updatedAt.toString() ?? 'new'}
            wallet={wallet}
            canChange={canChange}
            currency={currency}
          />
          {wallet && canChange && <ArchiveSection wallet={wallet} />}
        </>
      ) : (
        <EmptyState icon={<IconWallet />} title={t('not-found', 'Not found')} />
      )}
    </SettingsPage>
  );
};
