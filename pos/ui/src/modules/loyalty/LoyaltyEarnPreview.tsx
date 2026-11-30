import type { Outputs } from '@sales/pos-server';
import { cn } from 'erxes-ui';
import { formatNum } from '@/lib/money';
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

export const LoyaltyEarnPreview = ({ divided }: { divided: boolean }) => {
  const { earn, error } = useEarnPreview();

  if (error) {
    return (
      <div className="text-xs text-destructive-text">
        Оноог урьдчилан тооцож чадсангүй: {error.message}
      </div>
    );
  }

  if (!earn) return null;

  const outcome = () => {
    if (earn.error) return <span className="text-right text-destructive-text">{earn.error}</span>;

    if (earn.points) {
      return (
        <span className="shrink-0 font-semibold text-success-text">
          +{formatNum(earn.points)} оноо
        </span>
      );
    }

    const reasons = earn.skips.map((skip) => REASON_TEXT[skip.reason]).join(', ');

    return (
      <span className="text-right text-warning-text">0 оноо{reasons ? ` — ${reasons}` : ''}</span>
    );
  };

  return (
    <div
      className={cn('flex items-start justify-between gap-2 text-xs', divided && 'border-t pt-1')}
    >
      <span className="text-muted-foreground">
        Энэ худалдан авалтаар{earn.walletName ? ` · ${earn.walletName}` : ''}
      </span>
      {outcome()}
    </div>
  );
};
