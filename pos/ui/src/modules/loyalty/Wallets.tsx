import type { Outputs } from '@sales/pos-server';
import { format } from 'date-fns';
import { Badge } from '@/components/ui/badge';
import { formatNum } from '@/lib/money';

type Balance = NonNullable<Outputs['loyalty']['account']>['balances'][number];

/** Each wallet the buyer holds: balance and tier, points pending and what expires soon. */
export const Wallets = ({ balances, frozen }: { balances: Balance[]; frozen: boolean }) => (
  <>
    {frozen && <div className="text-xs text-red-500">Данс түр хаагдсан</div>}
    {balances.map((wallet) => (
      <div key={wallet.walletId} className="flex items-start justify-between gap-2 text-sm">
        <div className="flex min-w-0 items-center gap-1.5">
          <span className="truncate">{wallet.walletName || 'Оноо'}</span>
          {wallet.tierName && <Badge>{wallet.tierName}</Badge>}
        </div>
        <div className="shrink-0 text-right">
          <div className="font-semibold">{formatNum(wallet.balance)}</div>
          {!!wallet.pending && (
            <div className="text-xs text-neutral-500">
              +{formatNum(wallet.pending)} хүлээгдэж буй
            </div>
          )}
          {wallet.expiringSoon > 0 && wallet.expiringAt && (
            <div className="text-xs text-amber-600">
              {formatNum(wallet.expiringSoon)} {format(wallet.expiringAt, 'yyyy.MM.dd')}-нд дуусна
            </div>
          )}
        </div>
      </div>
    ))}
  </>
);
