import { IconAlarm, IconAlarmOff, IconClock } from '@tabler/icons-react';
import { Badge } from 'erxes-ui';
import { useEffect, useState } from 'react';

const pad = (value: number) => String(value).padStart(2, '0');

const distance = (date: Date, now: number) => {
  const total = Math.ceil(Math.abs(date.getTime() - now) / 1000);
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total - hours * 3600) / 60);

  return `${pad(hours)}:${pad(minutes)}:${pad(total - hours * 3600 - minutes * 60)}`;
};

export const TimerBadge = ({ date, isDueDate }: { date: Date; isDueDate: boolean }) => {
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    const tick = setInterval(() => setNow(Date.now()), 1000);

    return () => clearInterval(tick);
  }, []);

  const late = isDueDate && date.getTime() <= now;
  const Icon = late ? IconAlarmOff : isDueDate ? IconAlarm : IconClock;

  return (
    <Badge
      variant={late ? 'destructive' : 'secondary'}
      title={isDueDate ? 'Дуусах хүртэл' : 'Сүүлд өөрчилснөөс хойш'}
    >
      <Icon aria-hidden />
      <span className="tabular-nums">{distance(date, now)}</span>
    </Badge>
  );
};
