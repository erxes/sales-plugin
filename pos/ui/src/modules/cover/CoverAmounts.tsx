import {
  Card,
  CardContent,
  CardDescription,
  CardFooter,
  CardHeader,
  CardTitle,
} from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Textarea } from '@/components/ui/textarea';
import { useConfig } from '@/hooks/useConfig';
import { formatNum, toMajor } from '@/lib/money';
import type { Cover } from '@/lib/types';
import { paymentLabel } from '@/modules/payment/labels';
import { BankAmount } from './BankAmount';
import { type Counting, NOTES } from './coverDetails';
import { hasSettled, settlingBanks, terminalNoteId } from './settled';
import type { TerminalFetch } from './useTerminalFetch';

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

/** The cash-up's note, and a terminal's settlement still on its way. */
const Description = ({
  value,
  onChange,
  terminal,
}: {
  value: string;
  onChange: (value: string) => void;
  terminal: TerminalFetch;
}) => (
  <Card>
    <CardHeader>
      <CardTitle>Хаалтын тэмдэглэл</CardTitle>
    </CardHeader>
    <CardContent className="space-y-3">
      <Textarea
        aria-label="Хаалтын тэмдэглэл"
        value={value}
        onChange={(event) => onChange(event.target.value)}
      />
      {terminal.busy && <p role="status">Терминалын хүсэлт боловсруулагдаж байна...</p>}
      {terminal.pending && !terminal.busy && (
        <div role="alert" className="space-y-2">
          <p>Терминалын үр дүн хадгалагдаж дуусаагүй. Дахин терминал дуудахгүйгээр хадгална уу.</p>
          {!terminal.pending.response && (
            <p>
              Хүсэлт тасарсан тул терминал дээр хаалт хийгдсэн эсэхийг шалгана уу. Тасарсан
              хүсэлтийг тодорхойгүй үр дүнтэйгээр бүртгэнэ.
            </p>
          )}
          <Button type="button" onClick={terminal.retryPending}>
            {terminal.pending.response ? 'Үр дүнг дахин хадгалах' : 'Тасарсан хүсэлтийг бүртгэх'}
          </Button>
        </div>
      )}
    </CardContent>
  </Card>
);

/**
 * The cash-up's amounts: cash by notes and the note on the left; on the right the other types,
 * a bank's card type with its terminal's settlements. `checked` once saving was tried, to mark
 * the banks that haven't settled.
 */
export const CoverAmounts = ({
  cover,
  types,
  counting,
  onCounting,
  disabled,
  checked,
  terminal,
}: {
  cover: Cover;
  types: string[];
  counting: Counting;
  onCounting: (counting: Counting) => void;
  disabled: boolean;
  checked: boolean;
  terminal: TerminalFetch;
}) => {
  const { config, currency } = useConfig();
  const detailOf = (type: string) => cover.details.find((one) => one.paidType === type);
  const major = (type: string) => toMajor(detailOf(type)?.expected ?? 0, currency);
  const banks = settlingBanks(config, types);

  const amountProps = (type: string) => ({
    title: paymentLabel(config, type),
    expected: major(type),
    value: counting.counted[type] ?? '',
    onChange: (value: string) =>
      onCounting({ ...counting, counted: { ...counting.counted, [type]: value } }),
  });

  return (
    <fieldset disabled={disabled} className="my-4 grid gap-2 md:grid-cols-2">
      <div className="space-y-2">
        <CashAmounts
          expected={major('cash')}
          counts={counting.counts}
          onCounts={(counts) => onCounting({ ...counting, counts })}
        />
        <Description
          value={counting.description}
          onChange={(description) => onCounting({ ...counting, description })}
          terminal={terminal}
        />
      </div>
      <div className="space-y-2">
        {types
          .filter((type) => type !== 'cash' && !banks.some((bank) => bank === type))
          .map((type) => (
            <Amount key={type} {...amountProps(type)} />
          ))}
        {banks.map((bank) => (
          <BankAmount
            key={bank}
            id={terminalNoteId(bank)}
            {...amountProps(bank)}
            results={detailOf(bank)?.terminalResults ?? []}
            invalid={checked && !hasSettled(cover, bank)}
            loading={terminal.busy}
            onFetch={() => terminal.fetchTerminal(bank)}
          />
        ))}
      </div>
    </fieldset>
  );
};
