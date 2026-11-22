import type { Outputs } from '@sales/pos-server';
import { formatNum } from '@/lib/money';
import { cn } from '@/lib/utils';
import { useEarnPreview } from './useLoyalty';

type Skip = NonNullable<Outputs['loyalty']['earnPreview']>['skips'][number];

const REASON_TEXT: Record<Skip['reason'], string> = {
  'no-rows': 'оноо өгөх мөр тохируулаагүй',
  'no-tier-value': 'энэ зэрэглэлд утга тохируулаагүй',
  'conditions-not-met': 'нөхцөл хангагдаагүй',
  'no-amount': 'тооцох дүн алга',
  'rounded-to-zero': 'дүн бага тул 0 болсон',
  'held-past-reset': 'хүлээгдэх хугацаа reset-ээс хойш дуусна',
  'not-eligible': 'энэ wallet-д оноо авах шаардлага хангаагүй',
};

/** Said before paying, so a rule that stopped giving points shows at the till. */
export const LoyaltyEarnPreview = ({ className }: { className?: string }) => {
  const { earn, error } = useEarnPreview();

  if (error) {
    return (
      <div className={cn('text-xs text-red-500', className)}>
        Оноог урьдчилан тооцож чадсангүй: {error.message}
      </div>
    );
  }

  // Setup is the admin's to fix; the cashier sees nothing without an earning campaign.
  if (!earn) return null;

  const outcome = () => {
    if (earn.error) return <span className="text-right text-red-500">{earn.error}</span>;

    if (earn.points) {
      return (
        <span className="shrink-0 font-semibold text-green-700">
          +{formatNum(earn.points)} оноо
        </span>
      );
    }

    const reasons = earn.skips.map((skip) => REASON_TEXT[skip.reason]).join(', ');

    return (
      <span className="text-right text-amber-600">0 оноо{reasons ? ` — ${reasons}` : ''}</span>
    );
  };

  return (
    <div className={cn('space-y-0.5 border-t pt-1', className)}>
      <div className="flex items-start justify-between gap-2 text-xs">
        <span className="text-neutral-500">
          Энэ худалдан авалтаар{earn.walletName ? ` · ${earn.walletName}` : ''}
        </span>
        {outcome()}
      </div>
    </div>
  );
};
