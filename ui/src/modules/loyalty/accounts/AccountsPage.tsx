import { IconAward, IconUserCircle, IconWallet } from '@tabler/icons-react';
import {
  ListFilter,
  PageContainer,
  PageHeader,
  type TListFilterField,
  useListFilterParams,
  useOpenRecord,
  ViewBar,
} from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { PageBreadcrumb } from '~/components/PageBreadcrumb.tsx';
import { EmptyState } from '~/components/States.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { ACCOUNT_STATUSES, OWNER_TYPES, useLoyaltyLabels } from '@/loyalty/labels.ts';
import { LOYALTY_ACCOUNT_TYPE, useWallets } from '@/loyalty/record/accountRecord.ts';
import { AccountsTable, useAccounts } from './AccountsTable.tsx';

/** Every field the accounts narrow by; the API applies them (`api/src/modules/loyalty/accountList.ts`). */
const useAccountFields = (): TListFilterField[] => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const wallets = useWallets().data ?? [];

  return [
    {
      path: 'subject.number',
      label: t('account-number', 'Account number'),
      type: 'text',
      icon: FIELD_ICONS.number,
    },
    {
      path: 'subject.ownerType',
      label: t('owner-type', 'Owner type'),
      type: 'select',
      icon: IconUserCircle,
      options: OWNER_TYPES.map((value) => ({ value, label: labels.ownerType[value] })),
    },
    {
      path: 'subject.status',
      label: t('status', 'Status'),
      type: 'select',
      icon: FIELD_ICONS.status,
      options: ACCOUNT_STATUSES.map((value) => ({ value, label: labels.status[value] })),
    },
    {
      path: 'subject.walletId',
      label: t('wallet', 'Wallet'),
      type: 'select',
      icon: IconWallet,
      options: wallets.map((wallet) => ({ value: wallet.id, label: wallet.name })),
    },
    {
      path: 'subject.tier',
      label: t('tier', 'Tier'),
      type: 'select',
      icon: IconAward,
      options: wallets.flatMap((wallet) => [
        ...wallet.tiers.map((tier) => ({
          value: `${wallet.id}:${tier.key}`,
          label: `${wallet.name} · ${tier.name}`,
        })),
        ...(wallet.tiers.length
          ? [{ value: `${wallet.id}:none`, label: `${wallet.name} · ${t('no-tier', 'No tier')}` }]
          : []),
      ]),
    },
    {
      path: 'subject.createdAt',
      label: t('opened', 'Opened'),
      type: 'date',
      icon: FIELD_ICONS.date,
    },
  ];
};

/**
 * `/sales/loyalty/accounts`: every owner's loyalty account. Search takes an account number or
 * an owner's name, email or phone, as core finds them.
 */
export const AccountsPage = () => {
  const { t } = useTranslation('sales');
  const filters = useListFilterParams();
  const query = useAccounts(filters);
  const { open } = useOpenRecord();

  return (
    <PageContainer>
      <PageHeader>
        <PageHeader.Start variant="flush">
          <PageBreadcrumb
            items={[
              { label: t('loyalty', 'Loyalty'), icon: IconAward },
              { label: t('accounts', 'Accounts') },
            ]}
          />
        </PageHeader.Start>
      </PageHeader>
      <ViewBar recordType={LOYALTY_ACCOUNT_TYPE} allLabel={t('all-accounts', 'All accounts')}>
        <ListFilter
          id="sales-loyalty-accounts"
          recordType={LOYALTY_ACCOUNT_TYPE}
          fields={useAccountFields()}
          totalCount={query.data?.pages[0]?.totalCount}
        />
      </ViewBar>
      <AccountsTable
        query={query}
        filtered={Boolean(filters.filter || filters.search)}
        onOpen={(id) => open({ contentType: LOYALTY_ACCOUNT_TYPE, contentId: id })}
        empty={
          <EmptyState
            icon={<IconAward />}
            title={t('no-loyalty-accounts', 'No loyalty accounts yet')}
            description={t(
              'no-loyalty-accounts-hint',
              'An account opens the first time its owner earns points, or when points are given by hand.',
            )}
          />
        }
      />
    </PageContainer>
  );
};
