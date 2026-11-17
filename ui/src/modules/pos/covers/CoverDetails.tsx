import { Table, useFormat } from 'erxes-ui';
import { useTranslation } from 'react-i18next';

import type { PaymentType, PosCover } from '~/lib/types.ts';
import { detailTotal } from './coverTotals.ts';

type Detail = PosCover['details'][number];

const DetailTable = ({ detail, title }: { detail: Detail; title: string }) => {
  const format = useFormat();
  const { t } = useTranslation('sales');

  return (
    <section className="flex flex-col gap-1" aria-label={title}>
      <span className="flex justify-between text-sm">
        <h4 className="font-medium">{title}</h4>
        <span className="font-semibold tabular-nums">{format.number(detailTotal(detail))}</span>
      </span>
      {detail.paidSummary.length > 0 && (
        <Table>
          <Table.Header>
            <Table.Row>
              <Table.Head>{t('kind', 'Kind')}</Table.Head>
              <Table.Head className="text-right">{t('face-value', 'Face value')}</Table.Head>
              <Table.Head className="text-right">{t('count', 'Count')}</Table.Head>
              <Table.Head className="text-right">{t('amount', 'Amount')}</Table.Head>
            </Table.Row>
          </Table.Header>
          <Table.Body>
            {detail.paidSummary.map((row) => (
              <Table.Row key={`${row.kind}-${row.kindOfVal}`}>
                <Table.Cell>{row.kind}</Table.Cell>
                <Table.Cell className="text-right">
                  <span className="tabular-nums">{format.number(row.kindOfVal)}</span>
                </Table.Cell>
                <Table.Cell className="text-right">
                  <span className="tabular-nums">{format.number(row.value)}</span>
                </Table.Cell>
                <Table.Cell className="text-right">
                  <span className="tabular-nums">{format.number(row.amount)}</span>
                </Table.Cell>
              </Table.Row>
            ))}
          </Table.Body>
        </Table>
      )}
      {detail.terminalResults && detail.terminalResults.length > 0 && (
        <p className="text-xs text-muted-foreground">
          {t('terminal-results', '{{count}} card terminal settlements', {
            defaultValue_one: '{{count}} card terminal settlement',
            count: detail.terminalResults.length,
          })}
        </p>
      )}
    </section>
  );
};

/** What the cashier counted, per payment kind. */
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

  return (
    <section className="flex flex-col gap-4" aria-labelledby="cover-details">
      <h3 id="cover-details" className="text-sm font-semibold">
        {t('counted', 'Counted')}
      </h3>
      {cover.details.length === 0 && (
        <p className="text-sm text-muted-foreground">{t('nothing-counted', 'Nothing counted')}</p>
      )}
      {cover.details.map((detail) => (
        <DetailTable
          key={detail.paidType}
          detail={detail}
          title={titles.get(detail.paidType) ?? detail.paidType}
        />
      ))}
    </section>
  );
};
