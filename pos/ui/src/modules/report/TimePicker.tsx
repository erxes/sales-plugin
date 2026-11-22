import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';

const pad = (value: number) => String(value).padStart(2, '0');

const HOURS = Array.from({ length: 12 }, (_, index) => pad(index + 1));
const MINUTES = Array.from({ length: 60 }, (_, index) => pad(index));

/** A 12-hour hour as 0–23. */
const to24 = (hour: number, pm: boolean) => (pm ? (hour % 12) + 12 : hour % 12);

/** `HH:mm` as the old client picked it: a 12-hour hour, the minute and AM or PM. */
export const TimePicker = ({
  value,
  onChange,
}: {
  value: string;
  onChange: (value: string) => void;
}) => {
  const [hours = 0, minutes = 0] = /^([01]\d|2[0-3]):([0-5]\d)$/.test(value)
    ? value.split(':').map(Number)
    : [0, 0];

  const period = hours >= 12 ? 'PM' : 'AM';
  const hour12 = hours % 12 === 0 ? 12 : hours % 12;
  const emit = (hour: number, minute: number) => onChange(`${pad(hour)}:${pad(minute)}`);

  return (
    <div className="flex items-center gap-2">
      <div className="relative min-w-0 flex-1">
        <Select
          value={pad(hour12)}
          onValueChange={(hour) => emit(to24(Number(hour), period === 'PM'), minutes)}
        >
          <SelectTrigger>
            <SelectValue placeholder="HH" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              {HOURS.map((hour) => (
                <SelectItem key={hour} value={hour}>
                  {hour}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <span className="text-muted-foreground">:</span>
      <div className="relative min-w-0 flex-1">
        <Select value={pad(minutes)} onValueChange={(minute) => emit(hours, Number(minute))}>
          <SelectTrigger>
            <SelectValue placeholder="MM" />
          </SelectTrigger>
          <SelectContent className="max-h-60 overflow-y-auto">
            <SelectGroup>
              {MINUTES.map((minute) => (
                <SelectItem key={minute} value={minute}>
                  {minute}
                </SelectItem>
              ))}
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
      <div className="relative min-w-0 flex-1">
        <Select value={period} onValueChange={(next) => emit(to24(hour12, next === 'PM'), minutes)}>
          <SelectTrigger>
            <SelectValue placeholder="AM/PM" />
          </SelectTrigger>
          <SelectContent>
            <SelectGroup>
              <SelectItem value="AM">AM</SelectItem>
              <SelectItem value="PM">PM</SelectItem>
            </SelectGroup>
          </SelectContent>
        </Select>
      </div>
    </div>
  );
};
