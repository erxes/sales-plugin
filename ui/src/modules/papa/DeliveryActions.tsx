import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Input, Label, Switch, Textarea, useConfirm } from 'erxes-ui';
import { type ReactNode, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { PapaDelivery, PosOrderDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { PAPA_CANCELLABLE, PAPA_RESENDABLE } from './labels.ts';

const useHandlers = () => useMutationHandlers([orpc.papa.key(), orpc.posOrders.key()]);

/** A labelled box of the send form. */
const Field = ({ id, label, children }: { id: string; label: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1.5">
    <Label htmlFor={id}>{label}</Label>
    {children}
  </div>
);

/** Prices the delivery to the order's pin: a new price replaces an ended delivery. */
export const QuoteAction = ({ order }: { order: PosOrderDetail }) => {
  const { t } = useTranslation('sales');
  const quote = useMutation(orpc.papa.quote.mutationOptions(useHandlers()));
  const info = order.deliveryInfo;

  if (!info?.location || !info.address) {
    return (
      <p className="text-xs text-muted-foreground">
        {t(
          'papa-needs-pin',
          'The order has no delivery address or map pin, so Papa cannot price it.',
        )}
      </p>
    );
  }

  const { location, address } = info;

  return (
    <Button
      size="sm"
      disabled={quote.isPending}
      onClick={() =>
        quote.mutate({
          orderId: order.id,
          address,
          latitude: location.lat,
          longitude: location.lng,
        })
      }
    >
      {t('papa-get-price', 'Get a Papa price')}
    </Button>
  );
};

/** Who gets it and what the driver reads; Papa then announces it to drivers. */
export const SendAction = ({
  order,
  delivery,
}: {
  order: PosOrderDetail;
  delivery: PapaDelivery;
}) => {
  const { t } = useTranslation('sales');
  const [receiverName, setReceiverName] = useState('');
  const [receiverPhone, setReceiverPhone] = useState(order.deliveryInfo?.phone ?? '');
  const [note, setNote] = useState(order.deliveryInfo?.description ?? '');
  const [receiverPays, setReceiverPays] = useState(false);
  const send = useMutation(orpc.papa.send.mutationOptions(useHandlers()));
  const retry = delivery.status === 'FAILED';

  return (
    <form
      className="flex flex-col gap-3"
      onSubmit={(event) => {
        event.preventDefault();
        send.mutate({ orderId: order.id, receiverName, receiverPhone, note, receiverPays });
      }}
    >
      <Field id="papa-receiver-name" label={t('papa-receiver-name', 'Receiver name')}>
        <Input
          id="papa-receiver-name"
          value={receiverName}
          onChange={(e) => setReceiverName(e.target.value)}
        />
      </Field>
      <Field id="papa-receiver-phone" label={t('papa-receiver-phone', 'Receiver phone')}>
        <Input
          id="papa-receiver-phone"
          value={receiverPhone}
          onChange={(e) => setReceiverPhone(e.target.value)}
        />
      </Field>
      <Field id="papa-driver-note" label={t('papa-note', 'Driver note')}>
        <Textarea
          id="papa-driver-note"
          rows={2}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </Field>
      <div className="flex items-center gap-2">
        <Switch id="papa-receiver-pays" checked={receiverPays} onCheckedChange={setReceiverPays} />
        <Label htmlFor="papa-receiver-pays">
          {t('papa-receiver-pays', 'The receiver pays the fee')}
        </Label>
      </div>
      <div className="flex gap-2">
        <Button type="submit" size="sm" disabled={send.isPending}>
          {retry ? t('papa-send-again', 'Send again') : t('papa-send', 'Send to Papa')}
        </Button>
        {!retry && <QuoteAction order={order} />}
      </div>
    </form>
  );
};

/** Cancels a delivery no driver has started, saying why. */
const CancelAction = ({ delivery }: { delivery: PapaDelivery }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const [reason, setReason] = useState('');
  const cancel = useMutation(orpc.papa.cancel.mutationOptions(useHandlers()));

  return (
    <div className="flex flex-col gap-2">
      <Field id="papa-cancel-reason" label={t('papa-cancel-reason', 'Why cancel')}>
        <Textarea
          id="papa-cancel-reason"
          rows={2}
          value={reason}
          onChange={(e) => setReason(e.target.value)}
        />
      </Field>
      <Button
        size="sm"
        variant="destructive"
        className="self-start"
        disabled={cancel.isPending}
        onClick={() =>
          void confirm({
            message: t('papa-confirm-cancel', 'Cancel this Papa delivery?'),
          }).then(() => cancel.mutate({ orderId: delivery.orderId, reason }))
        }
      >
        {t('papa-cancel', 'Cancel delivery')}
      </Button>
    </div>
  );
};

/** Pays a delivered order's fee Papa could not take: from the wallet again, or as paid outside. */
const PayAction = ({ delivery }: { delivery: PapaDelivery }) => {
  const { t } = useTranslation('sales');
  const pay = useMutation(orpc.papa.pay.mutationOptions(useHandlers()));

  return (
    <div className="flex gap-2">
      <Button
        size="sm"
        variant="outline"
        disabled={pay.isPending}
        onClick={() => pay.mutate({ orderId: delivery.orderId, method: 'wallet' })}
      >
        {t('papa-pay-wallet', 'Pay from the Papa wallet')}
      </Button>
      <Button
        size="sm"
        variant="outline"
        disabled={pay.isPending}
        onClick={() => pay.mutate({ orderId: delivery.orderId, method: 'outside' })}
      >
        {t('papa-paid-outside', 'Paid outside Papa')}
      </Button>
    </div>
  );
};

/** The driver's photo of the hand-over, and accepting it. */
const PhotoAction = ({ delivery }: { delivery: PapaDelivery }) => {
  const { t } = useTranslation('sales');
  const photo = useQuery(orpc.papa.photo.queryOptions({ input: { orderId: delivery.orderId } }));
  const approve = useMutation(orpc.papa.approvePhoto.mutationOptions(useHandlers()));

  if (!photo.data?.image) return null;

  return (
    <div className="flex flex-col gap-2">
      <img
        src={photo.data.image}
        alt={t('papa-photo', 'The driver’s photo')}
        className="max-h-60 w-fit rounded-md border"
      />
      <Button
        size="sm"
        className="self-start"
        disabled={approve.isPending}
        onClick={() => approve.mutate({ orderId: delivery.orderId })}
      >
        {t('papa-approve-photo', 'Accept the photo')}
      </Button>
    </div>
  );
};

/** What staff can do with a delivery Papa holds, by its status. */
export const LiveActions = ({ delivery }: { delivery: PapaDelivery }) => {
  const { t } = useTranslation('sales');
  const { confirm } = useConfirm();
  const handlers = useHandlers();
  const refresh = useMutation(orpc.papa.refresh.mutationOptions(handlers));
  const markDelivered = useMutation(orpc.papa.markDelivered.mutationOptions(handlers));
  const orderId = delivery.orderId;
  const owned = delivery.status === 'FAILED' && Boolean(delivery.papaOrderId);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex gap-2">
        {delivery.papaOrderId && (
          <Button
            size="sm"
            variant="outline"
            disabled={refresh.isPending}
            onClick={() => refresh.mutate({ orderId })}
          >
            {t('papa-refresh', 'Ask Papa now')}
          </Button>
        )}
        {delivery.status === 'START' && (
          <Button
            size="sm"
            variant="outline"
            disabled={markDelivered.isPending}
            onClick={() =>
              void confirm({
                message: t(
                  'papa-confirm-delivered',
                  'Close the delivery as delivered, without the PIN or a photo?',
                ),
              }).then(() => markDelivered.mutate({ orderId }))
            }
          >
            {t('papa-mark-delivered', 'Mark delivered')}
          </Button>
        )}
      </div>
      {delivery.status === 'END' && !delivery.isPaid && <PayAction delivery={delivery} />}
      {delivery.hasPhotoProof && <PhotoAction delivery={delivery} />}
      {(PAPA_CANCELLABLE.includes(delivery.status) || owned) && (
        <CancelAction delivery={delivery} />
      )}
    </div>
  );
};

/** Whether the delivery can be priced afresh. */
export const canQuote = (delivery: PapaDelivery | null) =>
  !delivery ||
  (PAPA_RESENDABLE.includes(delivery.status) &&
    !(delivery.status === 'FAILED' && (delivery.papaOrderId || delivery.createUncertain)));
