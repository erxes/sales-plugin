import { ClockIcon, TimerIcon, TimerOffIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { cn } from '@/lib/utils';

const pad = (value: number) => String(value).padStart(2, '0');

/** `01:05:09`: how far `date` is from now, either way. */
const distance = (date: Date, now: number) => {
  const total = Math.ceil(Math.abs(date.getTime() - now) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total - hours * 3600) / 60);

  return `${pad(hours)}:${pad(minutes)}:${pad(total - hours * 3600 - minutes * 60)}`;
};

/**
 * The time since the order last changed, or until it is due, ticking each second; red once a due
 * order is late.
 */
export const TimerBadge = ({ date, isDueDate }: { date: Date; isDueDate: boolean }) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(tick);
  }, []);

  const late = isDueDate && date.getTime() <= now;
  const Icon = late ? TimerOffIcon : isDueDate ? TimerIcon : ClockIcon;

  return (
    <span
      className={cn(
        'inline-flex h-7 items-center gap-1.5 rounded-md px-2 text-sm font-semibold tabular-nums',
        late ? 'bg-destructive text-destructive-foreground' : 'bg-muted text-foreground',
      )}
      title={isDueDate ? 'Дуусах хүртэл' : 'Сүүлд өөрчилснөөс хойш'}
    >
      <Icon className="size-4" aria-hidden />
      {distance(date, now)}
    </span>
  );
};
