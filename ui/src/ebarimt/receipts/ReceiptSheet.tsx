import { useQuery } from '@tanstack/react-query';
import { Label, Sheet } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { ErrorState, Loading } from '../../components/States.tsx';
import { paths } from '../../layout/paths.ts';
import { useDates, useMoney } from '../../lib/format.ts';
import type { ReceiptDetail } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { MNT } from '../labels.ts';
import { StatusBadge } from '../StatusBadge.tsx';
import { ReceiptActions } from './ReceiptActions.tsx';
import { ReceiptSource } from './ReceiptSource.tsx';

const Row = ({ label, children }: { label: string; children: ReactNode }) => (
  <span className="flex items-baseline gap-2 text-sm">
    <Label variant="muted" className="w-36 shrink-0">
      {label}
    </Label>
    <span className="min-w-0 flex-1 break-words">{children || '—'}</span>
  </span>
);

const Properties = ({ receipt }: { receipt: ReceiptDetail }) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const dates = useDates();

  return (
    <div className="flex flex-col gap-2">
      <Row label={t('status', 'Status')}>
        <StatusBadge receipt={receipt} />
      </Row>
      <Row label={t('source', 'Source')}>
        <ReceiptSource receipt={receipt} />
      </Row>
      <Row label={t('bill-id', 'Bill id')}>
        <span className="font-mono text-xs">{receipt.billId}</span>
      </Row>
      <Row label={t('number', 'Number')}>{receipt.number}</Row>
      <Row label={t('bill-date', 'Bill date')}>
        {receipt.billDate ?? dates.dateTime(receipt.createdAt)}
      </Row>
      <Row label={t('lottery', 'Lottery')}>
        <span className="font-mono">{receipt.lottery}</span>
      </Row>
      <Row label={t('bill-type', 'Bill type')}>
        {receipt.type === 'B2B_RECEIPT'
          ? t('b2b', 'Company')
          : receipt.type
            ? t('b2c', 'Person')
            : ''}
      </Row>
      <Row label={t('buyer', 'Buyer')}>
        {[receipt.customerName, receipt.customerTin, receipt.consumerNo].filter(Boolean).join(', ')}
      </Row>
      <Row label={t('amount', 'Amount')}>{money(receipt.totalAmount, MNT)}</Row>
      <Row label={t('vat', 'VAT')}>{money(receipt.totalVat, MNT)}</Row>
      <Row label={t('city-tax', 'City tax')}>{money(receipt.totalCityTax, MNT)}</Row>
      {receipt.inactiveAt && (
        <Row label={t('inactive-since', 'Inactive since')}>
          {dates.dateTime(receipt.inactiveAt)}
        </Row>
      )}
      {receipt.returnOfId && (
        <Row label={t('returns', 'Returns')}>
          <Link
            className="font-medium underline underline-offset-2"
            to={paths.ebarimtReceipt(receipt.returnOfId)}
          >
            {t('original-receipt', 'The original receipt')}
          </Link>
        </Row>
      )}
    </div>
  );
};

const Returns = ({ receipt }: { receipt: ReceiptDetail }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  if (receipt.returns.length === 0) return null;

  return (
    <section className="flex flex-col gap-1" aria-labelledby="receipt-returns">
      <h3 id="receipt-returns" className="text-sm font-semibold">
        {t('receipt-returns', 'Returns')}
      </h3>
      {receipt.returns.map((one) => (
        <Link
          key={one.id}
          to={paths.ebarimtReceipt(one.id)}
          className="flex items-center gap-2 rounded-md px-2 py-1 text-sm hover:bg-muted/50"
        >
          <span className="flex-1">{dates.dateTime(one.createdAt)}</span>
          <StatusBadge receipt={one} />
        </Link>
      ))}
    </section>
  );
};

/** What PosAPI answered, as it sent it. */
const Response = ({ receipt }: { receipt: ReceiptDetail }) => {
  const { t } = useTranslation('sales');

  return (
    <section className="flex flex-col gap-2" aria-labelledby="receipt-response">
      <h3 id="receipt-response" className="text-sm font-semibold">
        {t('posapi-response', 'PosAPI response')}
      </h3>
      {receipt.error && <p className="text-sm text-destructive">{receipt.error}</p>}
      <pre className="styled-scroll max-h-80 overflow-auto rounded-md bg-muted p-3 text-xs">
        {receipt.response === null || receipt.response === undefined
          ? t('no-response', 'No response yet')
          : JSON.stringify(receipt.response, null, 2)}
      </pre>
    </section>
  );
};

/** One receipt opened from the list (`?receipt=<id>`). */
export const ReceiptSheet = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const { t } = useTranslation('sales');
  const receipt = useQuery(orpc.ebarimt.receipt.queryOptions({ input: { id } }));

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size="lg">
        <Sheet.Header>
          <Sheet.Title>
            <span className="block truncate">
              {receipt.data?.billId ?? receipt.data?.number ?? t('receipt', 'Receipt')}
            </span>
          </Sheet.Title>
          <Sheet.Description className="sr-only">{t('receipt', 'Receipt')}</Sheet.Description>
          {receipt.data && <ReceiptActions receipt={receipt.data} />}
          <Sheet.Close />
        </Sheet.Header>
        <Sheet.Content className="min-h-0 overflow-y-auto">
          <div className="flex flex-col gap-6">
            {receipt.error && (
              <ErrorState error={receipt.error} retry={() => void receipt.refetch()} />
            )}
            {receipt.isPending && <Loading />}
            {receipt.data && (
              <>
                <Properties receipt={receipt.data} />
                <Returns receipt={receipt.data} />
                <Response receipt={receipt.data} />
              </>
            )}
          </div>
        </Sheet.Content>
      </Sheet.View>
    </Sheet>
  );
};
