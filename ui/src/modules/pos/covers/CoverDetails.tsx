import { Table, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import type { PaymentType, PosCover } from '~/lib/types.ts';
import { useOrgMoney } from '@/pos/reports/useOrgMoney.ts';
import { coverTotals } from './coverTotals.ts';
import { TerminalResults } from './TerminalResults.tsx';

type Detail = PosCover['details'][number];

/** An amount at a row's end; one that says money is missing or over stands out. */
const Money = ({ amount, alert = false }: { amount: number; alert?: boolean }) => {
  const money = useOrgMoney();

  return (
    <Table.Cell className="text-right">
      <span className={alert ? 'font-semibold tabular-nums text-destructive-text' : 'tabular-nums'}>
        {money(amount)}
      </span>
    </Table.Cell>
  );
};

const Amounts = ({
  label,
  amounts,
}: {
  label: string;
  amounts: ReturnType<typeof coverTotals>;
}) => (
  <Table.Row>
    <Table.Cell>{label}</Table.Cell>
    <Money amount={amounts.expected} />
    <Money amount={amounts.counted} />
    <Money amount={amounts.difference} alert={amounts.difference !== 0} />
  </Table.Row>
);

/** Each payment type: what its orders came to, what the cashier counted, and what is missing. */
const TypesTable = ({ cover, titleOf }: { cover: PosCover; titleOf: (type: string) => string }) => {
  const { t } = useTranslation('sales');

  return (
    <Table>
      <Table.Header>
        <Table.Row>
          <Table.Head>{t('payment-type', 'Payment type')}</Table.Head>
          <Table.Head className="text-right">{t('expected', 'Expected')}</Table.Head>
          <Table.Head className="text-right">{t('counted', 'Counted')}</Table.Head>
          <Table.Head className="text-right">{t('difference', 'Difference')}</Table.Head>
        </Table.Row>
      </Table.Header>
      <Table.Body>
        {cover.details.map((detail) => (
          <Amounts
            key={detail.paidType}
            label={titleOf(detail.paidType)}
            amounts={coverTotals({ details: [detail] })}
          />
        ))}
        <Amounts label={t('total', 'Total')} amounts={coverTotals(cover)} />
      </Table.Body>
    </Table>
  );
};

/** The cash as the cashier counted it: how many of each note. */
const CashNotes = ({ notes }: { notes: Detail['paidSummary'] }) => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const title = t('cash-notes', 'Cash counted');

  return (
    <section className="flex flex-col gap-1" aria-label={title}>
      <h4 className="text-sm font-medium">{title}</h4>
      <Table>
        <Table.Header>
          <Table.Row>
            <Table.Head className="text-right">{t('face-value', 'Face value')}</Table.Head>
            <Table.Head className="text-right">{t('count', 'Count')}</Table.Head>
            <Table.Head className="text-right">{t('amount', 'Amount')}</Table.Head>
          </Table.Row>
        </Table.Header>
        <Table.Body>
          {notes.map((note) => (
            <Table.Row key={note.kindOfVal}>
              <Table.Cell className="text-right">
                <span className="tabular-nums">{format.number(note.kindOfVal)}</span>
              </Table.Cell>
              <Table.Cell className="text-right">
                <span className="tabular-nums">{format.number(note.value)}</span>
              </Table.Cell>
              <Money amount={note.amount} />
            </Table.Row>
          ))}
        </Table.Body>
      </Table>
    </section>
  );
};

/**
 * What the cashier counted against what the orders say, per payment type, as the till's receipt
 * has it; then the cash by its notes, and each bank terminal's settlements.
 */
export const CoverDetails = ({
  cover,
  paymentTypes,
}: {
  cover: PosCover;
  paymentTypes: PaymentType[];
}) => {
  const { t } = useTranslation('sales');

  const titles = new Map<string, string>([
    ['cash', t('cash', 'Cash')],
    ['mobile', t('card', 'Card')],
    ...paymentTypes.map((type): [string, string] => [type.type, type.title]),
  ]);

  const titleOf = (type: string) => titles.get(type) || type;
  const notes = cover.details.find((detail) => detail.paidType === 'cash')?.paidSummary ?? [];

  return (
    <section className="flex flex-col gap-4" aria-labelledby="cover-details">
      <h3 id="cover-details" className="text-sm font-semibold">
        {t('counted', 'Counted')}
      </h3>
      {cover.details.length === 0 ? (
        <p className="text-sm text-muted-foreground">{t('nothing-counted', 'Nothing counted')}</p>
      ) : (
        <TypesTable cover={cover} titleOf={titleOf} />
      )}
      {notes.length > 0 && <CashNotes notes={notes} />}
      {cover.details
        .filter((detail) => detail.terminalResults.length > 0)
        .map((detail) => (
          <TerminalResults
            key={detail.paidType}
            title={titleOf(detail.paidType)}
            results={detail.terminalResults}
          />
        ))}
    </section>
  );
};
