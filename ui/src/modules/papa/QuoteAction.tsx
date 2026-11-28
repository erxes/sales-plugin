import { useMutation } from '@tanstack/react-query';
import { Button, Input, Label } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { PapaDelivery, PosOrderDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { CITY, type Point, TileMap } from './DeliveryMap.tsx';

const PIN_ZOOM = 16;
const CITY_ZOOM = 12;

/** Where the order goes: the last price's address and pin, else as the till or web shop took it. */
const startOf = (order: PosOrderDetail, delivery?: PapaDelivery | null) => {
  if (delivery?.toAddress && delivery.toLatitude !== null && delivery.toLongitude !== null) {
    return {
      address: delivery.toAddress,
      point: { latitude: delivery.toLatitude, longitude: delivery.toLongitude },
    };
  }

  const info = order.deliveryInfo;

  const point = info?.location
    ? { latitude: info.location.lat, longitude: info.location.lng }
    : null;

  return { address: info?.address ?? '', point };
};

/** The address box and the map staff click to move the pin. */
const PinPicker = ({
  address,
  point,
  onAddress,
  onPoint,
}: {
  address: string;
  point: Point | null;
  onAddress: (address: string) => void;
  onPoint: (point: Point) => void;
}) => {
  const { t } = useTranslation('sales');
  const [center, setCenter] = useState(point ?? CITY);
  const [zoom, setZoom] = useState(point ? PIN_ZOOM : CITY_ZOOM);

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="papa-address">{t('papa-address', 'Delivery address')}</Label>
        <Input
          id="papa-address"
          value={address}
          onChange={(event) => onAddress(event.target.value)}
        />
      </div>
      <TileMap
        pins={point ? [{ point, className: 'bg-foreground' }] : []}
        around={[center]}
        zoom={zoom}
        onZoom={(next) => {
          setCenter(point ?? center);
          setZoom(next);
        }}
        onPick={onPoint}
        pickLabel={t('papa-pick-pin', 'Click where the order goes')}
      />
      <p className="text-xs text-muted-foreground">
        {point
          ? t('papa-pin-at', 'Pin at {{lat}}, {{lng}}. Click the map to move it.', {
              lat: point.latitude.toFixed(5),
              lng: point.longitude.toFixed(5),
            })
          : t('papa-pin-none', 'Click the map where the order goes.')}
      </p>
    </div>
  );
};

/**
 * Prices the delivery to the order's pin; staff can fix the address or move the pin first, and
 * the order keeps what they set. A new price replaces an ended delivery.
 */
export const QuoteAction = ({
  order,
  delivery,
}: {
  order: PosOrderDetail;
  delivery?: PapaDelivery | null;
}) => {
  const { t } = useTranslation('sales');

  const quote = useMutation(
    orpc.papa.quote.mutationOptions(useMutationHandlers([orpc.papa.key(), orpc.posOrders.key()])),
  );

  const start = startOf(order, delivery);
  const [address, setAddress] = useState(start.address);
  const [point, setPoint] = useState(start.point);
  const [editing, setEditing] = useState(!start.address || !start.point);
  const ready = Boolean(address.trim() && point);

  const price = () => {
    if (!point) return;

    quote.mutate(
      {
        orderId: order.id,
        address: address.trim(),
        latitude: point.latitude,
        longitude: point.longitude,
      },
      { onSuccess: () => setEditing(false) },
    );
  };

  return (
    <div className="flex flex-col gap-3">
      {editing && (
        <PinPicker address={address} point={point} onAddress={setAddress} onPoint={setPoint} />
      )}
      <div className="flex gap-2">
        <Button type="button" size="sm" disabled={!ready || quote.isPending} onClick={price}>
          {t('papa-get-price', 'Get a Papa price')}
        </Button>
        {!editing && (
          <Button type="button" size="sm" variant="outline" onClick={() => setEditing(true)}>
            {t('papa-change-pin', 'Change address or pin')}
          </Button>
        )}
      </div>
    </div>
  );
};
