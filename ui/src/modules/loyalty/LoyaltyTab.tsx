import { useQuery } from '@tanstack/react-query';
import { type TRelationTabProps, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { useMe } from '~/lib/me.ts';
import type { OwnerType } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { addSalesStyles } from '~/pluginStyles.ts';
import { useLoyaltyLabels, usePoints } from './labels.ts';
import { LOYALTY_ACCOUNT_TYPE } from './record/accountRecord.ts';

addSalesStyles();

/** The owner the host record is: core's customer or company itself. */
const ownerOf = ({ contentType }: TRelationTabProps): OwnerType | null =>
  contentType === 'core:customer' ? 'customer' : contentType === 'core:company' ? 'company' : null;

/**
 * "Loyalty" on a customer or company: its account, each wallet's balance and tier. A wallet
 * row opens the account on top in the same panel, with its history.
 */
export const LoyaltyTab = (props: TRelationTabProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const labels = useLoyaltyLabels();
  const formatPoints = usePoints();
  const { open } = useOpenRecord();
  const ownerType = ownerOf(props);
  const allowed = me.sees('loyalty.view');

  const account = useQuery({
    ...orpc.loyaltyAccounts.ofOwner.queryOptions({
      input: { ownerType: ownerType ?? 'customer', ownerId: props.contentId },
    }),
    enabled: allowed && Boolean(ownerType),
  });

  const data = account.data;
  const openAccount = () => data && open({ contentType: LOYALTY_ACCOUNT_TYPE, contentId: data.id });

  return (
    <div className="p-1">
      <RecordRows
        denied={
          !me.loading && !allowed
            ? t('no-loyalty-access', 'You don’t have access to loyalty.')
            : undefined
        }
        loading={me.loading || (Boolean(ownerType) && account.isPending)}
        error={account.error}
        empty={!data?.balances.length}
      >
        {data?.balances.map((balance) => (
          <RecordRow
            key={balance.walletId}
            onOpen={openAccount}
            name={balance.walletName}
            amount={formatPoints(balance.balance)}
            status={[
              balance.tierName,
              balance.pending > 0 &&
                t('pending-points', '{{points}} pending', {
                  points: formatPoints(balance.pending),
                }),
              data.status !== 'active' && labels.status[data.status],
            ]
              .filter(Boolean)
              .join(' · ')}
            date={data.number}
          />
        ))}
      </RecordRows>
    </div>
  );
};
