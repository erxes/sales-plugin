import { IconAward, IconPlus, IconUserCircle, IconUsers, IconWallet } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Badge, Button, PageContainer, type RecordTableColumnDef } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNavigate } from 'react-router-dom';
import { column, CursorTable, NameCell, TextCell } from '~/components/CursorTable.tsx';
import { SettingsHeader } from '~/components/SettingsTable.tsx';
import { EmptyState } from '~/components/States.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useMe } from '~/lib/me.ts';
import type { LoyaltyWallet } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useLoyaltyLabels } from '@/loyalty/labels.ts';

const useColumns = (onOpen: (id: string) => void): RecordTableColumnDef<LoyaltyWallet>[] => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();

  return [
    column<LoyaltyWallet>('name', t('name', 'Name'), FIELD_ICONS.name, 240, (wallet) => (
      <NameCell onOpen={() => onOpen(wallet.id)}>{wallet.name}</NameCell>
    )),
    column<LoyaltyWallet>('owners', t('owners', 'Owners'), IconUserCircle, 130, (wallet) => (
      <TextCell>{labels.ownerType[wallet.ownerType]}</TextCell>
    )),
    column<LoyaltyWallet>('tiers', t('tiers', 'Tiers'), IconAward, 240, (wallet) => (
      <TextCell>
        {wallet.tiers
          .filter((tier) => !tier.deprecated)
          .toSorted((a, b) => a.order - b.order)
          .map((tier) => tier.name)
          .join(' → ')}
      </TextCell>
    )),
    column<LoyaltyWallet>('accounts', t('accounts', 'Accounts'), IconUsers, 110, (wallet) => (
      <TextCell align="end">{wallet.accounts}</TextCell>
    )),
    column<LoyaltyWallet>('status', t('status', 'Status'), FIELD_ICONS.status, 110, (wallet) => (
      <span className="flex h-8 items-center px-2">
        {wallet.archivedAt && <Badge variant="secondary">{t('archived', 'Archived')}</Badge>}
      </span>
    )),
  ];
};

/** `/sales/settings/loyalty/wallets`: the kinds of points accounts hold, archived ones last. */
export const WalletsPage = () => {
  const { t } = useTranslation('sales');
  const canChange = useMe().can('loyalty_wallet.manage');
  const wallets = useQuery(orpc.loyaltyWallets.list.queryOptions({ input: {} }));
  const navigate = useNavigate();
  const open = (id: string) => void navigate(paths.settingsLoyaltyWallet(id));
  const add = canChange ? () => open('new') : undefined;

  return (
    <PageContainer>
      <SettingsHeader
        title={t('wallets', 'Wallets')}
        icon={IconWallet}
        parent={{ label: t('loyalty', 'Loyalty'), icon: IconAward }}
        addLabel={t('add-wallet', 'Add wallet')}
        onAdd={add}
      />
      <CursorTable
        tableId="sales_loyalty_wallets"
        columns={useColumns(open)}
        rows={wallets.data ?? []}
        loading={wallets.isPending}
        error={wallets.error}
        retry={() => void wallets.refetch()}
        filtered={false}
        empty={
          <EmptyState
            icon={<IconWallet />}
            title={t('no-wallets', 'No wallets yet')}
            description={t(
              'no-wallets-hint',
              'A wallet is a kind of points: what one is worth, its tiers, and when points reset or expire.',
            )}
            action={
              add && (
                <Button onClick={add}>
                  <IconPlus />
                  {t('add-wallet', 'Add wallet')}
                </Button>
              )
            }
          />
        }
      />
    </PageContainer>
  );
};
