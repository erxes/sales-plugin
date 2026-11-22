import { ClockIcon } from 'lucide-react';
import { useCartPrices } from '@/hooks/useCartPrices';
import { describeSchedule, type ScheduleTone } from '@/lib/pricingReason';
import { cn } from '@/lib/utils';
import { usePricingSchedule } from './usePricingSchedule';

const TONE_CLASS: Record<ScheduleTone, string> = {
  active: 'bg-green-50 text-green-800',
  ending: 'bg-amber-50 text-amber-800',
  idle: 'bg-neutral-100 text-neutral-600',
};

/**
 * Why the cart's lines are or are not discounted by a scheduled plan right now, and that the plans
 * couldn't price it when the sales API can't be asked.
 */
export const PricingScheduleBanner = () => {
  const { statuses, now, hasOrder } = usePricingSchedule();
  const { pricingError } = useCartPrices();

  if (!statuses.length && !pricingError) return null;

  return (
    <div className="space-y-1 px-4 pb-3">
      {pricingError && (
        <div
          className={cn('flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs', TONE_CLASS.idle)}
        >
          <ClockIcon className="h-3 w-3 shrink-0" />
          <span className="truncate">Үнийн хөнгөлөлт шалгах боломжгүй: {pricingError}</span>
        </div>
      )}
      {statuses.map((status) => {
        const { tone, text } = describeSchedule(status, now, hasOrder);

        return (
          <div
            key={status.planId}
            className={cn(
              'flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs',
              TONE_CLASS[tone],
            )}
          >
            <ClockIcon className="h-3 w-3 shrink-0" />
            <span className="truncate">{text}</span>
          </div>
        );
      })}
    </div>
  );
};
