import { Button, Input, Select, TimeField } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { ActiveWindow } from '~/lib/types.ts';
import { isOneOf } from '@/ebarimt/labels.ts';
import { usePricingLabels, WINDOW_TYPES } from './labels.ts';

type WindowType = ActiveWindow['type'];

/** The same times on a window of another type, with that type's days. */
const windowOf = (type: WindowType, { startTime, endTime }: ActiveWindow): ActiveWindow => {
  switch (type) {
    case 'daily':
      return { type, startTime, endTime };
    case 'weekly':
      return { type, startTime, endTime, weekDays: [1, 2, 3, 4, 5] };
    case 'monthly':
      return { type, startTime, endTime, monthDays: [1] };
    case 'yearly':
      return { type, startTime, endTime, fromMonthDay: '01-01', toMonthDay: '12-31' };
  }
};

const toggled = (days: number[], day: number) =>
  days.includes(day)
    ? days.filter((each) => each !== day)
    : [...days, day].toSorted((a, b) => a - b);

/** Days as buttons that stay pressed while picked. */
const DayButtons = ({
  days,
  labels,
  picked,
  onChange,
}: {
  days: number[];
  labels: (day: number) => string;
  picked: number[];
  onChange: (days: number[]) => void;
}) => (
  <div className="flex flex-wrap gap-1">
    {days.map((day) => (
      <Button
        key={day}
        type="button"
        size="sm"
        variant={picked.includes(day) ? 'default' : 'outline'}
        aria-pressed={picked.includes(day)}
        className="min-w-9"
        onClick={() => onChange(toggled(picked, day))}
      >
        {labels(day)}
      </Button>
    ))}
  </div>
);

const WEEK = [1, 2, 3, 4, 5, 6, 0];

const MONTH = Array.from({ length: 31 }, (_, index) => index + 1);

const useWeekDays = () => {
  const { t } = useTranslation('sales');

  return [
    t('sun', 'Sun'),
    t('mon', 'Mon'),
    t('tue', 'Tue'),
    t('wed', 'Wed'),
    t('thu', 'Thu'),
    t('fri', 'Fri'),
    t('sat', 'Sat'),
  ];
};

/** The first and last `MM-DD` of a yearly window; a later start than end wraps the new year. */
const YearDays = ({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (days: { fromMonthDay: string; toMonthDay: string }) => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <div className="grid grid-cols-2 gap-2">
      <Input
        aria-label={t('from-month-day', 'From (MM-DD)')}
        placeholder="MM-DD"
        value={from}
        onChange={(event) => onChange({ fromMonthDay: event.target.value, toMonthDay: to })}
      />
      <Input
        aria-label={t('to-month-day', 'Until (MM-DD)')}
        placeholder="MM-DD"
        value={to}
        onChange={(event) => onChange({ fromMonthDay: from, toMonthDay: event.target.value })}
      />
    </div>
  );
};

/** One time the plan holds: its days and its hours on the organisation's clock. */
export const WindowEditor = ({
  value,
  onChange,
}: {
  value: ActiveWindow;
  onChange: (window: ActiveWindow) => void;
}) => {
  const { t } = useTranslation('sales');
  const labels = usePricingLabels();

  const dayNames = useWeekDays();

  return (
    <div className="flex min-w-0 flex-1 flex-col gap-2">
      <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
        <Select
          value={value.type}
          onValueChange={(type) => isOneOf(WINDOW_TYPES, type) && onChange(windowOf(type, value))}
        >
          <Select.Trigger className="h-8" aria-label={t('window-type', 'Repeats')}>
            <Select.Value />
          </Select.Trigger>
          <Select.Content>
            {WINDOW_TYPES.map((type) => (
              <Select.Item key={type} value={type}>
                {labels.window[type]}
              </Select.Item>
            ))}
          </Select.Content>
        </Select>
        <TimeField
          aria-label={t('start-time', 'From')}
          value={value.startTime}
          onValueChange={(startTime) => onChange({ ...value, startTime })}
        />
        <TimeField
          aria-label={t('end-time', 'Until')}
          // A time box has no 24:00; midnight reads the same, as the end of the day.
          value={value.endTime === '24:00' ? '00:00' : value.endTime}
          onValueChange={(endTime) => onChange({ ...value, endTime })}
        />
      </div>
      {value.type === 'weekly' && (
        <DayButtons
          days={WEEK}
          labels={(day) => dayNames[day] ?? ''}
          picked={value.weekDays}
          onChange={(weekDays) => onChange({ ...value, weekDays })}
        />
      )}
      {value.type === 'monthly' && (
        <DayButtons
          days={MONTH}
          labels={String}
          picked={value.monthDays}
          onChange={(monthDays) => onChange({ ...value, monthDays })}
        />
      )}
      {value.type === 'yearly' && (
        <YearDays
          from={value.fromMonthDay}
          to={value.toMonthDay}
          onChange={(days) => onChange({ ...value, ...days })}
        />
      )}
    </div>
  );
};
