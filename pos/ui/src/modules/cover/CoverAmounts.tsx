import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useConfig } from '@/hooks/useConfig';
import { formatNum, toMajor } from '@/lib/money';
import { paymentLabel } from '@/modules/payment/labels';
import { NOTES } from './coverDetails';

/** What the cashier typed: how many of each note, and each other type's total. */
export interface Counting {
  counts: Record<number, string>;
  counted: Record<string, string>;
  description: string;
}

/** A count typed in: a whole positive number, or nothing. */
const countOf = (value: string) => (Number(value) > 0 ? String(Number(value)) : '');

const Totals = ({ expected, total }: { expected: number; total: number }) => (
  <>
    <div className="w-1/3 space-y-1">
      <Label>Систем дүн</Label>
      <Input disabled value={formatNum(expected)} />
    </div>
    <div className="w-1/3 space-y-1">
      <Label>Зөрүү</Label>
      <Input disabled value={formatNum(expected - total)} />
    </div>
  </>
);

/** The cash by notes, against what the cash sales came to. */
const CashAmounts = ({
  expected,
  counts,
  onCounts,
}: {
  expected: number;
  counts: Record<number, string>;
  onCounts: (counts: Record<number, string>) => void;
}) => {
  const total = NOTES.reduce((sum, note) => sum + note * (Number(counts[note]) || 0), 0);

  return (
    <Card>
      <CardHeader>
        <CardTitle>Мөнгөн дэвсгэртийн задаргаа</CardTitle>
        <CardDescription>
          Дэвсгэрт тус бүрийн тоог оруулж, системээс гаргасан дүнтэй харьцуулж хянана уу
        </CardDescription>
      </CardHeader>
      <CardContent>
        <div className="flex items-center space-x-2 pb-1">
          <Label className="w-1/3">Дэвсгэрт</Label>
          <Label className="w-1/3">Дэвсгэртийн тоо</Label>
          <Label className="w-1/3">Дүн</Label>
        </div>
        {NOTES.map((note) => (
          <div className="flex items-center space-x-2 pb-2" key={note}>
            <Input className="w-1/3 text-right" disabled value={note.toLocaleString()} />
            <Input
              className="w-1/3"
              type="number"
              aria-label={`${note.toLocaleString()} дэвсгэртийн тоо`}
              value={counts[note] ?? ''}
              onChange={(event) => onCounts({ ...counts, [note]: countOf(event.target.value) })}
            />
            <Input
              className="w-1/3 text-right"
              disabled
              value={((Number(counts[note]) || 0) * note).toLocaleString()}
            />
          </div>
        ))}
        <CardFooter className="flex items-center space-x-2 p-0">
          <Totals expected={expected} total={total} />
          <div className="w-1/3 space-y-1">
            <Label>Бүгд</Label>
            <Input value={formatNum(total)} disabled />
          </div>
        </CardFooter>
      </CardContent>
    </Card>
  );
};

/** One other payment type: what its sales came to, and the total the cashier counted. */
const Amount = ({
  title,
  expected,
  value,
  onChange,
}: {
  title: string;
  expected: number;
  value: string;
  onChange: (value: string) => void;
}) => (
  <Card>
    <CardHeader>
      <CardTitle>{title}</CardTitle>
    </CardHeader>
    <CardContent>
      <div className="flex items-center space-x-2">
        <Totals expected={expected} total={Number(value) || 0} />
        <div className="w-1/3 space-y-1">
          <Label>Бүгд</Label>
          <Input
            type="number"
            aria-label={`${title} бүгд`}
            value={value}
            onChange={(event) => onChange(Number(event.target.value) > 0 ? event.target.value : '')}
          />
        </div>
      </div>
    </CardContent>
  </Card>
);

/** The cash-up's amounts: cash by notes and the note on the left, the other types on the right. */
export const CoverAmounts = ({
  types,
  expected,
  counting,
  onCounting,
  disabled,
}: {
  types: string[];
  expected: Map<string, number>;
  counting: Counting;
  onCounting: (counting: Counting) => void;
  disabled: boolean;
}) => {
  const { config, currency } = useConfig();
  const major = (type: string) => toMajor(expected.get(type) ?? 0, currency);

  return (
    <fieldset disabled={disabled} className="my-4 grid gap-2 md:grid-cols-2">
      <div className="space-y-2">
        <CashAmounts
          expected={major('cash')}
          counts={counting.counts}
          onCounts={(counts) => onCounting({ ...counting, counts })}
        />
        <Card>
          <CardHeader>
            <CardTitle>Хаалтын тэмдэглэл</CardTitle>
          </CardHeader>
          <CardContent className="space-y-3">
            <Textarea
              aria-label="Хаалтын тэмдэглэл"
              value={counting.description}
              onChange={(event) => onCounting({ ...counting, description: event.target.value })}
            />
          </CardContent>
        </Card>
      </div>
      <div className="space-y-2">
        {types
          .filter((type) => type !== 'cash')
          .map((type) => (
            <Amount
              key={type}
              title={paymentLabel(config, type)}
              expected={major(type)}
              value={counting.counted[type] ?? ''}
              onChange={(value) =>
                onCounting({ ...counting, counted: { ...counting.counted, [type]: value } })
              }
            />
          ))}
      </div>
    </fieldset>
  );
};
