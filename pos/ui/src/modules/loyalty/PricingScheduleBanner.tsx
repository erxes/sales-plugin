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

/** What the till says when the hub couldn't ask the sales API about pricing plans. */
const PRICING_SKIPPED =
  'Үнийн хямдрал тооцогдсонгүй: борлуулалтын системд холбогдож чадсангүй, үндсэн үнээр тооцлоо';

/**
 * Why the cart's lines are or are not discounted by a scheduled plan right now, and that the plans
 * didn't price it when the sales API couldn't be asked.
 */
export const PricingScheduleBanner = () => {
  const { statuses, now, hasOrder } = usePricingSchedule();
  const { pricingSkipped } = useCartPrices();

  if (!statuses.length && !pricingSkipped) return null;

  return (
    <div className="space-y-1 px-4 pb-3">
      {pricingSkipped && (
        <div
          className={cn('flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs', TONE_CLASS.idle)}
        >
          <ClockIcon className="h-3 w-3 shrink-0" />
          <span className="truncate">{PRICING_SKIPPED}</span>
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
