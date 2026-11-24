import { QRCodeSVG } from 'qrcode.react';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import type { Order, Receipt } from '@/lib/types';

/** One issued receipt: its QR, its bill id, the buyer's lottery or the company, and its taxes. */
const Issued = ({ receipt, order }: { receipt: Receipt; order: Order }) => {
  const { currency } = useConfig();
  const money = (amount: number) => formatMoney(amount, currency);

  return (
    <div className="receipt-print__section flex items-center gap-2">
      {receipt.qrData && <QRCodeSVG value={receipt.qrData} size={96} />}
      <div className="space-y-0.5 text-[11px]">
        <p>
          ДДТД: <span className="font-semibold break-all">{receipt.billId}</span>
        </p>
        {receipt.type === 'B2B_RECEIPT' ? (
          <>
            {receipt.customerTin && receipt.customerTin !== order.registerNumber && (
              <p>
                ТТД: <span className="font-semibold">{receipt.customerTin}</span>
              </p>
            )}
            {order.registerNumber && (
              <p>
                РД: <span className="font-semibold">{order.registerNumber}</span>
              </p>
            )}
            {receipt.customerName && (
              <p>
                Нэр: <span className="font-semibold">{receipt.customerName}</span>
              </p>
            )}
          </>
        ) : (
          receipt.lottery && (
            <p>
              Сугалаа: <span className="font-semibold">{receipt.lottery}</span>
            </p>
          )
        )}
        {receipt.totalVat > 0 && <p>НӨАТ: {money(receipt.totalVat)}</p>}
        {receipt.totalCityTax > 0 && <p>НХАТ: {money(receipt.totalCityTax)}</p>}
        <p>Дүн: {money(receipt.totalAmount)}</p>
      </div>
    </div>
  );
};

/**
 * The sale's eBarimt receipts on its printout: each issued one, the lines kept off PosAPI as an
 * inner receipt, and a receipt that did not go through, to send again from history.
 */
export const EbarimtBlock = ({
  order,
  receipts,
}: {
  order: Order;
  receipts: Receipt[] | undefined;
}) => {
  const { currency } = useConfig();

  const active = (receipts ?? []).filter(
    (receipt) => receipt.kind === 'put' && !receipt.inactiveAt,
  );

  return (
    <>
      {active.map((receipt) => {
        if (receipt.status === 'success') {
          return <Issued key={receipt.id} receipt={receipt} order={order} />;
        }

        if (receipt.status === 'unsent') {
          return (
            <div key={receipt.id} className="receipt-print__section text-[11px]">
              Түр баримт: {formatMoney(receipt.totalAmount, currency)}
            </div>
          );
        }

        return (
          <div key={receipt.id} className="receipt-print__section text-[11px]">
            И-баримт гараагүй{receipt.error ? `: ${receipt.error}` : ''}
          </div>
        );
      })}
    </>
  );
};
