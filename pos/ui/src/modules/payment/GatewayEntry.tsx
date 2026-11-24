import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useSetAtom } from 'jotai';
import { XIcon } from 'lucide-react';
import { QRCodeSVG } from 'qrcode.react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { onError } from '@/components/ui/use-toast';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney, toMajor, toMinor } from '@/lib/money';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { Invoice } from '@/lib/types';
import { currentPaymentTypeAtom } from '@/store/ui.store';
import { Keys } from './Keys';

/** How often the till asks whether the payer paid. */
const CHECK_EVERY_MS = 3000;

const STATUS_TEXT: Partial<Record<Invoice['status'], string>> = {
  cancelled: 'Нэхэмжлэх цуцлагдсан',
  expired: 'Нэхэмжлэхийн хугацаа дууссан',
  failed: 'Төлбөр амжилтгүй боллоо',
};

/** What the payer scans or opens: the QR, the short link and each bank app's link. */
const PayerView = ({ invoice }: { invoice: Invoice }) => {
  const { currency } = useConfig();
  const { qrText, qrImage, shortUrl, links } = invoice.payment;

  return (
    <div className="flex flex-col items-center gap-3 py-2">
      <div className="rounded-xl bg-white p-3">
        {qrText ? (
          <QRCodeSVG value={qrText} size={220} />
        ) : (
          qrImage && <img src={qrImage} alt="Төлбөрийн QR код" className="size-[220px]" />
        )}
      </div>
      <p className="text-xl font-black">{formatMoney(invoice.amount, currency)}</p>
      {shortUrl && <p className="text-sm text-neutral-300 break-all">{shortUrl}</p>}
      {links.length > 0 && (
        <div className="flex flex-wrap justify-center gap-2">
          {links.map((link) => (
            <a
              key={link.link}
              href={link.link}
              className="rounded-md border border-slate-500 px-2 py-1 text-xs"
              target="_blank"
              rel="noreferrer"
            >
              {link.name}
            </a>
          ))}
        </div>
      )}
    </div>
  );
};

/**
 * The invoice waiting for the payer: the till asks after it until it is paid, then goes back to the
 * payment types with the payment on the order. Backing out cancels it.
 */
const Waiting = ({ invoice, onDone }: { invoice: Invoice; onDone: () => void }) => {
  const queryClient = useQueryClient();

  const { data: current = invoice } = useQuery({
    queryKey: orpc.invoices.check.queryKey({ input: { id: invoice.id } }),
    queryFn: async () => {
      const checked = await orpc.invoices.check.call({ id: invoice.id });

      if (checked.status === 'paid') {
        await refreshOrders(queryClient);
        onDone();
      }

      return checked;
    },
    refetchInterval: (query) =>
      query.state.data?.status === 'pending' || !query.state.data ? CHECK_EVERY_MS : false,
  });

  const cancel = useMutation(
    orpc.invoices.cancel.mutationOptions({
      onSuccess: async () => {
        await queryClient.invalidateQueries({ queryKey: orpc.invoices.ofOrder.key() });
        onDone();
      },
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <>
      <div className="flex items-center justify-between border-b border-white/20 pb-2 mb-2">
        <span className="text-neutral-300">
          {STATUS_TEXT[current.status] ?? 'Төлбөр хүлээж байна…'}
        </span>
        <Button
          size="sm"
          variant="ghost"
          className="hover:bg-slate-900 hover:text-white"
          loading={cancel.isPending}
          onClick={() =>
            current.status === 'pending' ? cancel.mutate({ id: invoice.id }) : onDone()
          }
        >
          <XIcon className="mr-1 h-4 w-4" />
          {current.status === 'pending' ? 'Цуцлах' : 'Буцах'}
        </Button>
      </div>
      {current.status === 'pending' && <PayerView invoice={current} />}
    </>
  );
};

/** How much the invoice asks: what is left by default, never more. */
const AskAmount = ({ gatewayId }: { gatewayId: string }) => {
  const queryClient = useQueryClient();
  const setType = useSetAtom(currentPaymentTypeAtom);
  const { order, unpaid } = useActiveOrder();
  const { currency } = useConfig();
  const [text, setText] = useState(String(toMajor(unpaid, currency)));
  const amount = Math.min(toMinor(Number(text.replace(/[^0-9.]/g, '')) || 0, currency), unpaid);

  const create = useMutation(
    orpc.invoices.create.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.invoices.ofOrder.key() }),
      onError: ({ message }) => onError(message),
    }),
  );

  if (!order) return null;

  return (
    <>
      <div className="flex justify-between items-center p-1 pb-2 mb-4 border-b border-white/20">
        <div className="flex-auto">
          <div className="flex items-center text-3xl font-black mb-2">
            <span className="min-w-11 flex-none px-2">{currency === 'MNT' ? '₮' : currency}</span>
            <Input
              className="border-none px-2"
              focus={false}
              aria-label="Нэхэмжлэх дүн"
              inputMode="decimal"
              value={text}
              onChange={(event) => setText(event.target.value.replace(/[^0-9.]/g, ''))}
            />
          </div>
          <span className="text-neutral-300">Интернэт холболт шаардлагатай</span>
        </div>
        <div className="flex flex-auto items-center justify-end space-x-2">
          <Button
            className="font-bold whitespace-nowrap bg-green-500 hover:bg-green-500/90"
            loading={create.isPending}
            onClick={() => create.mutate({ orderId: order.id, gatewayId, amount })}
            disabled={amount <= 0}
          >
            QR үүсгэх
          </Button>
          <Button
            size="sm"
            variant="ghost"
            aria-label="Буцах"
            className="px-2 h-8 hover:bg-slate-900 hover:text-white"
            onClick={() => setType(null)}
          >
            <XIcon className="w-4 h-4" />
          </Button>
        </div>
      </div>
      <Keys value={text} onChange={setText} />
    </>
  );
};

/** An online payment through one of the POS's gateways: the amount, then the payer's QR. */
export const GatewayEntry = ({ gatewayId }: { gatewayId: string }) => {
  const setType = useSetAtom(currentPaymentTypeAtom);
  const { order } = useActiveOrder();

  const { data: invoices = [], isLoading } = useQuery({
    ...orpc.invoices.ofOrder.queryOptions({ input: { orderId: order?.id ?? '' } }),
    enabled: Boolean(order),
  });

  // The waiting invoice of this gateway, when the dialog was closed on it.
  const waiting = invoices.find(
    (invoice) => invoice.gatewayId === gatewayId && invoice.status === 'pending',
  );

  if (isLoading) return null;

  return waiting ? (
    <Waiting key={waiting.id} invoice={waiting} onDone={() => setType(null)} />
  ) : (
    <AskAmount gatewayId={gatewayId} />
  );
};
