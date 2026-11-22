import { ClockIcon, TimerIcon, TimerOffIcon } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Badge } from '@/components/ui/badge';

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
    <Badge variant={late ? 'destructive' : 'outline'}>
      <Icon className="mr-1 h-4 w-4" />
      {distance(date, now)}
    </Badge>
  );
};
