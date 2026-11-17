import { IconCalendar, IconCalendarCheck } from '@tabler/icons-react';
import { cn, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useNow } from '~/lib/useNow.ts';
import type { Deal } from '~/lib/types.ts';

const DAY = 24 * 60 * 60 * 1000;

type DateValue = NonNullable<Deal['closeDate']>;

type Dated = Pick<Deal, 'startDate' | 'closeDate' | 'isComplete'>;

/** Where the deal stands against its close date. */
const statusOf = (deal: Dated, now: number) => {
  if (deal.isComplete) return 'complete';

  if (!deal.closeDate) return 'open';

  const left = new Date(deal.closeDate).getTime() - now;

  if (left < 0) return 'overdue';

  return left < DAY ? 'soon' : 'open';
};

const STATUS_COLORS = {
  complete: 'text-muted-foreground line-through',
  overdue: 'bg-destructive/10 text-destructive-text',
  soon: 'bg-warning/10 text-warning',
  open: 'text-muted-foreground',
};

/**
 * The deal's start and close dates on its card: "Nov 3 – Nov 20", the year only when it isn't
 * this one. Red once the close date has passed, amber in its last day, struck through when done.
 */
export const DealDates = ({ deal }: { deal: Dated }) => {
  const { t } = useTranslation('sales');
  const now = useNow();
  const format = useFormat();

  if (!deal.startDate && !deal.closeDate) return null;

  const year = new Date(now).getFullYear();

  const short = (value: DateValue) =>
    format.date(value, new Date(value).getFullYear() === year ? 'MMM d' : 'PP');

  const status = statusOf(deal, now);

  const title = [
    deal.startDate && t('start-on', 'Starts {{date}}', { date: format.date(deal.startDate) }),
    deal.closeDate &&
      t('close-on', 'Closes {{date}} ({{relative}})', {
        date: format.date(deal.closeDate),
        relative: format.relative(deal.closeDate, now),
      }),
  ]
    .filter(Boolean)
    .join(' · ');

  const Icon = status === 'complete' ? IconCalendarCheck : IconCalendar;

  return (
    <span
      className={cn(
        'flex min-w-0 items-center gap-1 rounded px-1 py-0.5 -mx-1 tabular-nums',
        STATUS_COLORS[status],
      )}
      title={title}
    >
      <Icon className="size-3.5 shrink-0" />
      <span className="truncate">
        {deal.startDate && short(deal.startDate)}
        {deal.startDate && deal.closeDate && ' – '}
        {deal.closeDate && short(deal.closeDate)}
      </span>
    </span>
  );
};
