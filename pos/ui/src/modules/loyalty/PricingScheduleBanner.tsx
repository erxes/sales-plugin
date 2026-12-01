import { IconClock } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { useCartPrices } from '@/hooks/useCartPrices';
import { describeSchedule, type ScheduleTone } from '@/lib/pricingReason';
import { usePricingSchedule } from './usePricingSchedule';

const TONE_CLASS: Record<ScheduleTone, string> = {
  active: 'bg-success/10 text-success-text',
  ending: 'bg-warning/10 text-warning-text',
  idle: 'bg-muted text-muted-foreground',
};

const PRICING_SKIPPED =
  'Үнийн хямдрал тооцогдсонгүй: борлуулалтын системд холбогдож чадсангүй, үндсэн үнээр тооцлоо';

const Line = ({ tone, text }: { tone: ScheduleTone; text: string }) => (
  <div className={cn('flex items-center gap-1.5 rounded-sm px-2 py-1 text-xs', TONE_CLASS[tone])}>
    <IconClock className="size-3 shrink-0" />
    <span className="truncate">{text}</span>
  </div>
);

export const PricingScheduleBanner = () => {
  const { statuses, now, hasOrder } = usePricingSchedule();
  const { pricingSkipped } = useCartPrices();

  if (!statuses.length && !pricingSkipped) return null;

  return (
    <div className="mt-2 flex flex-col gap-1">
      {pricingSkipped && <Line tone="idle" text={PRICING_SKIPPED} />}
      {statuses.map((status) => (
        <Line key={status.planId} {...describeSchedule(status, now, hasOrder)} />
      ))}
    </div>
  );
};
