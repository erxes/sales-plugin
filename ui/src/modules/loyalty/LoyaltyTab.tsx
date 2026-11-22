import { useQuery } from '@tanstack/react-query';
import { type TRelationTabProps, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { RecordRow, RecordRows } from '~/components/RecordRows.tsx';
import { useMe } from '~/lib/me.ts';
import type { OwnerType } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { addSalesStyles } from '~/pluginStyles.ts';
import { OwnerVouchers } from '@/loyalty/vouchers/OwnerVouchers.tsx';
import { useLoyaltyLabels, usePoints } from './labels.ts';
import { LOYALTY_ACCOUNT_TYPE } from './record/accountRecord.ts';

addSalesStyles();

type Owned = { ownerType: OwnerType; ownerId: string };

/** The owner the host record is: core's customer or company itself. */
const ownerOf = ({ contentType, contentId }: TRelationTabProps): Owned | null => {
  if (contentType === 'core:customer') return { ownerType: 'customer', ownerId: contentId };

  return contentType === 'core:company' ? { ownerType: 'company', ownerId: contentId } : null;
};

/** The owner's account: each wallet's balance and tier; a row opens the account on top. */
const Balances = (owner: Owned) => {
  const { t } = useTranslation('sales');
  const labels = useLoyaltyLabels();
  const formatPoints = usePoints();
  const { open } = useOpenRecord();
  const account = useQuery(orpc.loyaltyAccounts.ofOwner.queryOptions({ input: owner }));
  const data = account.data;
  const openAccount = () => data && open({ contentType: LOYALTY_ACCOUNT_TYPE, contentId: data.id });

  return (
    <section className="flex flex-col">
      <h3 className="px-2 pt-3 pb-1 text-xs font-medium text-muted-foreground">
        {t('balances', 'Balances')}
      </h3>
      <RecordRows loading={account.isPending} error={account.error} empty={!data?.balances.length}>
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
    </section>
  );
};

/**
 * "Loyalty" on a customer or company: its account, each wallet's balance and tier, then its
 * vouchers, each part for members who may see it. A wallet row opens the account on top in the
 * same panel, with its history; a voucher opens itself there.
 */
export const LoyaltyTab = (props: TRelationTabProps) => {
  const { t } = useTranslation('sales');
  const me = useMe();
  const owner = ownerOf(props);
  const balances = me.sees('loyalty.view');
  const vouchers = me.sees('voucher.view');

  if (me.loading || !owner || (!balances && !vouchers)) {
    return (
      <div className="p-1">
        <RecordRows
          denied={
            !me.loading && !balances && !vouchers
              ? t('no-loyalty-access', 'You don’t have access to loyalty.')
              : undefined
          }
          loading={me.loading}
          error={null}
          empty
        >
          {null}
        </RecordRows>
      </div>
    );
  }

  return (
    <div className="p-1">
      {balances && <Balances {...owner} />}
      {vouchers && <OwnerVouchers {...owner} />}
    </div>
  );
};
