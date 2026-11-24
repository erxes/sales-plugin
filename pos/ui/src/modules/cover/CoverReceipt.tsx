import { Separator } from '@/components/ui/separator';
import { useConfig } from '@/hooks/useConfig';
import { formatDate } from '@/lib/dates';
import { formatNum, toMajor } from '@/lib/money';
import type { Cover, CoverDetail } from '@/lib/types';
import { paymentLabel } from '@/modules/payment/labels';

const Row = ({ cells }: { cells: [string, string, string] }) => (
  <div className="flex items-center receipt-print__row">
    <span className="w-1/3 tabular-nums">{cells[0]}</span>
    <span className="w-1/3 text-center tabular-nums">{cells[1]}</span>
    <span className="w-1/3 text-right tabular-nums font-semibold">{cells[2]}</span>
  </div>
);

const Heads = ({ cells }: { cells: [string, string, string] }) => (
  <div className="flex items-center font-semibold">
    <span className="w-1/3">{cells[0]}</span>
    <span className="w-1/3 text-center">{cells[1]}</span>
    <span className="w-1/3 text-right">{cells[2]}</span>
  </div>
);

/**
 * One payment type: the notes counted for cash, then what was sold, the difference and the count,
 * and when a bank's terminal settled.
 */
const DetailSection = ({ detail }: { detail: CoverDetail }) => {
  const { config, currency } = useConfig();
  const money = (amount: number) => formatNum(toMajor(amount, currency));

  return (
    <div className="receipt-print__section space-y-1">
      <div className="font-semibold">{paymentLabel(config, detail.paidType)}</div>
      {detail.paidType === 'cash' && (
        <>
          <Heads cells={['Дэвсгэрт', 'Тоо ширхэг', 'Дүн']} />
          <Separator className="bg-black/15" />
          {detail.paidSummary.map((note) => (
            <Row
              key={note.kindOfVal}
              cells={[String(note.kindOfVal), String(note.value), money(note.amount)]}
            />
          ))}
          <Separator className="bg-black/15" />
        </>
      )}
      <Heads cells={['Систем дүн', 'Зөрүү', 'Нийт']} />
      <Separator className="bg-black/15" />
      <Row
        cells={[
          money(detail.expected),
          money(detail.expected - detail.counted),
          money(detail.counted),
        ]}
      />
      <Separator className="bg-black/15" />
      {detail.terminalResults.length > 0 && (
        <>
          <div className="font-semibold">Терминалын хаалт:</div>
          {detail.terminalResults.map((result) => (
            <div key={result.id} className="receipt-print__row">
              {formatDate(new Date(result.createdAt))}
              {result.response === undefined && ' (хариу ирээгүй)'}
            </div>
          ))}
          <Separator className="bg-black/15" />
        </>
      )}
    </div>
  );
};

/** The cash-up as the old client printed it: who made and confirmed it, each type, the note. */
export const CoverReceipt = ({ cover }: { cover: Cover }) => {
  const { config } = useConfig();
  const emails = new Map(config.users.map((user) => [user.id, user.email ?? '']));

  return (
    <div className="receipt-print space-y-2">
      <header className="border-b border-black/15 pb-2">
        <h1 className="receipt-print__title">Хаалтын баримт</h1>
        <p className="receipt-print__meta">
          <span className="font-semibold">Үүсгэсэн:</span> {emails.get(cover.userId)} /
          {formatDate(cover.createdAt)}/
        </p>
        <p className="receipt-print__meta">
          <span className="font-semibold">Баталгаажуулсан:</span>{' '}
          {cover.updatedBy && emails.get(cover.updatedBy)} /{formatDate(cover.updatedAt)}/
        </p>
        <p className="receipt-print__meta">
          <span className="font-semibold">Огноо:</span> {formatDate(cover.beginAt)} -{' '}
          {formatDate(cover.endAt)}
        </p>
      </header>
      {cover.details.map((detail) => (
        <DetailSection key={detail.paidType} detail={detail} />
      ))}
      <div className="receipt-print__section">
        <div className="font-semibold">Тэмдэглэл:</div>
        <div className="whitespace-pre-wrap">{cover.description}</div>
      </div>
      <div className="receipt-print__section">
        <span className="font-semibold">Гарын үсэг:</span> ________________________
      </div>
    </div>
  );
};
