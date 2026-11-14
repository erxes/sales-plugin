import { DatePicker } from 'erxes-ui';
import { dayParam, dayStart } from '../lib/dates.ts';

/** A from–to day range kept as `YYYY-MM-DD` texts; clearing it clears both. */
export const DateRangeFilter = ({
  from,
  to,
  placeholder,
  onChange,
}: {
  from: string | null;
  to: string | null;
  placeholder: string;
  onChange: (from: string | null, to: string | null) => void;
}) => (
  <DatePicker
    mode="range"
    variant="outline"
    clearable
    allowNull
    placeholder={placeholder}
    className="h-8 w-auto justify-start font-normal"
    value={{ from: dayStart(from), to: dayStart(to) }}
    onChange={(range) => {
      if (range && !(range instanceof Date) && !Array.isArray(range)) {
        onChange(range.from ? dayParam(range.from) : null, range.to ? dayParam(range.to) : null);
      } else {
        onChange(null, null);
      }
    }}
  />
);
