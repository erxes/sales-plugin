import { useAtomValue } from 'jotai';
import { z } from 'zod';
import { useMultiQueryState } from '@/hooks/useQueryState';
import type { ReportDateType } from '@/lib/types';
import type { FilterOption } from '@/modules/filter/FilterSelect';
import { parseDateRange } from '@/modules/filter/date-filter/parseDateRange';
import { currentUserAtom } from '@/store/config.store';

const DATE_TYPE_LABELS: Record<ReportDateType, string> = {
  paid: 'Төлсөн',
  created: 'Үүсгэсэн',
  modified: 'Сүүлд өөрчилсөн',
  due: 'Гүйцэтгэх',
  close: 'Хаагдсан',
  return: 'Буцаасан',
};

const isDateType = (value: string): value is ReportDateType => value in DATE_TYPE_LABELS;

export const DATE_TYPE_OPTIONS: FilterOption[] = Object.entries(DATE_TYPE_LABELS).map(
  ([value, label]) => ({ value, label }),
);

export const LABELS = {
  users: 'Ажилчид',
  dateType: 'Огнооны төрөл',
  date: 'Хугацаа',
  time: 'Цаг',
};

const TIME = '([01]\\d|2[0-3]):[0-5]\\d';

/** `HH:mm-HH:mm`: the time of day the range starts on its first day and ends on its last. */
export const TimeRangeSchema = z.string().regex(new RegExp(`^${TIME}-${TIME}$`));

export const DEFAULT_TIME = '00:00-23:59';

/** The cashiers picked; `[]` is every cashier. */
export const UsersSchema = z.array(z.string()).max(100);

const ReportQuery = z.object({
  users: UsersSchema,
  dateType: z.string(),
  date: z.string(),
  time: TimeRangeSchema,
});

/** Whether any of the report's filters is in the URL. */
export const useReportFiltered = () => {
  const [query] = useMultiQueryState(ReportQuery);

  return Object.values(query).some((value) => value !== undefined && value !== null);
};

export const splitTimeRange = (value: string | null | undefined) => {
  const [start = '00:00', end = '23:59'] = (value ?? DEFAULT_TIME).split('-');

  return { start, end };
};

/** `day` at `time` (`HH:mm`); `endOfMinute` takes the minute's last millisecond. */
const at = (day: Date, time: string, endOfMinute: boolean) => {
  const [hours = 0, minutes = 0] = time.split(':').map(Number);
  const date = new Date(day);

  date.setHours(hours, minutes, endOfMinute ? 59 : 0, endOfMinute ? 999 : 0);

  return date;
};

/** What the report is asked for, or why the filters can't ask for one. */
export type ReportRequest =
  | { userIds: string[]; dateType: ReportDateType; from: Date; to: Date; error?: undefined }
  | { error: string };

/**
 * The report the URL's filters ask for: the signed-in cashier's paid orders of today unless the
 * filters say otherwise.
 */
export const useReportRequest = (): ReportRequest => {
  const currentUser = useAtomValue(currentUserAtom);
  const [query] = useMultiQueryState(ReportQuery);
  const range = parseDateRange(query.date ?? 'today') ?? parseDateRange('today');
  const { start, end } = splitTimeRange(query.time);

  if (!range) return { error: 'Огноо буруу байна' };

  const from = at(range.from, start, false);
  const to = at(range.to, end, true);

  if (from > to) return { error: 'Дуусах хугацаа эхлэхээс хойш байх ёстой' };

  return {
    userIds: query.users ?? (currentUser ? [currentUser.id] : []),
    dateType: query.dateType && isDateType(query.dateType) ? query.dateType : 'paid',
    from,
    to,
  };
};
