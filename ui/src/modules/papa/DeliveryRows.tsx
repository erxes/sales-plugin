import {
  IconAlertTriangle,
  IconCar,
  IconCash,
  IconHash,
  IconMapPin,
  IconNote,
  IconRoute,
  IconSteeringWheel,
  IconTruckDelivery,
  IconUser,
} from '@tabler/icons-react';
import { Badge, PanelSection, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { nameOf, useMembers } from '~/lib/people.ts';
import type { PapaDelivery } from '~/lib/types.ts';
import { DeliveryMap } from './DeliveryMap.tsx';
import { usePapaStatusLabels, usePapaStepLabels } from './labels.ts';

/** A map at the point, in a new tab. */
const MapLink = ({
  latitude,
  longitude,
  label,
}: {
  latitude: number;
  longitude: number;
  label: string;
}) => (
  <a
    className="text-primary underline-offset-2 hover:underline"
    href={`https://www.google.com/maps?q=${String(latitude)},${String(longitude)}`}
    target="_blank"
    rel="noreferrer"
  >
    {label}
  </a>
);

type Props = { delivery: PapaDelivery };

/** Whether Papa took its fee: only a delivered order is charged, so before that there is none to pay. */
const PapaFeeState = ({ delivery }: Props) => {
  const { t } = useTranslation('sales');

  if (delivery.isPaid && delivery.deliveredAt) return t('papa-fee-yes', 'Paid');

  if (delivery.status === 'END') return t('papa-fee-no', 'Not paid yet');

  return delivery.closedAt
    ? t('papa-fee-none', 'Nothing to pay')
    : t('papa-fee-later', 'After delivery');
};

/** Status, fee, where it goes and Papa's codes. */
const Summary = ({ delivery }: Props) => {
  const { t } = useTranslation('sales');
  const statuses = usePapaStatusLabels();
  const money = useMoney();

  return (
    <PanelSection title={t('papa-delivery', 'Papa delivery')}>
      <Row icon={FIELD_ICONS.status} label={t('status', 'Status')}>
        <Badge variant="secondary">{statuses[delivery.status] ?? delivery.status}</Badge>
      </Row>
      <Row icon={IconCash} label={t('papa-fee', 'Papa fee')}>
        {delivery.price === null ? null : money(delivery.price, 'MNT')}
      </Row>
      <Row icon={IconCash} label={t('papa-fee-paid', 'Papa fee paid')}>
        <PapaFeeState delivery={delivery} />
      </Row>
      <Row icon={IconRoute} label={t('papa-distance', 'Distance')}>
        {[
          delivery.distance && `${delivery.distance} km`,
          delivery.duration !== null && t('minutes', '{{count}} min', { count: delivery.duration }),
        ]
          .filter(Boolean)
          .join(' · ')}
      </Row>
      <Row icon={IconMapPin} label={t('papa-to', 'To')}>
        {delivery.toLatitude !== null && delivery.toLongitude !== null ? (
          <MapLink
            latitude={delivery.toLatitude}
            longitude={delivery.toLongitude}
            label={delivery.toAddress ?? t('papa-on-map', 'On the map')}
          />
        ) : (
          delivery.toAddress
        )}
      </Row>
      <Row icon={IconHash} label={t('papa-code', 'Papa code')}>
        {delivery.code}
      </Row>
      <Row icon={IconHash} label={t('papa-order-id', 'Papa order id')}>
        {delivery.papaOrderId && (
          <span className="select-all font-mono">{delivery.papaOrderId}</span>
        )}
      </Row>
      <Row icon={IconHash} label={t('papa-pincodes', 'Pick-up / drop-off PIN')}>
        {[delivery.pincode, delivery.endPincode].filter(Boolean).join(' / ')}
      </Row>
    </PanelSection>
  );
};

/** The driver, where they are now, and who receives it. */
const People = ({ delivery }: Props) => {
  const { t } = useTranslation('sales');

  const driverAt =
    delivery.driverLatitude !== null && delivery.driverLongitude !== null
      ? { latitude: delivery.driverLatitude, longitude: delivery.driverLongitude }
      : null;

  return (
    <PanelSection title={t('papa-people', 'Driver and receiver')}>
      <Row icon={IconSteeringWheel} label={t('papa-driver', 'Driver')}>
        {[delivery.driverName, delivery.driverPhone].filter(Boolean).join(' · ')}
      </Row>
      <Row icon={IconCar} label={t('papa-vehicle', 'Vehicle')}>
        {[delivery.carType, delivery.carPlate].filter(Boolean).join(' · ')}
      </Row>
      <Row icon={IconTruckDelivery} label={t('papa-driver-now', 'Driver now')}>
        {driverAt && <MapLink {...driverAt} label={t('papa-see-on-map', 'See on the map')} />}
      </Row>
      <Row icon={IconUser} label={t('papa-receiver', 'Receiver')}>
        {[delivery.receiverName, delivery.receiverPhone].filter(Boolean).join(' · ')}
      </Row>
      <Row icon={IconNote} label={t('papa-note', 'Driver note')}>
        {delivery.note && <span className="whitespace-pre-line">{delivery.note}</span>}
      </Row>
    </PanelSection>
  );
};

/** When it was sent, delivered or ended and by whom, and the deal's step. */
const History = ({ delivery }: Props) => {
  const { t } = useTranslation('sales');
  const steps = usePapaStepLabels();
  const dates = useDates();
  const people = useMembers([delivery.sentBy, delivery.cancelledBy]);

  return (
    <PanelSection title={t('papa-history', 'History')}>
      <Row icon={FIELD_ICONS.date} label={t('papa-sent', 'Sent')}>
        {delivery.sentAt &&
          [
            dates.dateTime(delivery.sentAt),
            delivery.sentBy
              ? nameOf(people.get(delivery.sentBy))
              : t('papa-automatic', 'automatically'),
          ].join(' · ')}
      </Row>
      <Row icon={FIELD_ICONS.date} label={t('papa-delivered', 'Delivered')}>
        {delivery.deliveredAt && dates.dateTime(delivery.deliveredAt)}
      </Row>
      {delivery.closedAt && (
        <Row icon={FIELD_ICONS.date} label={t('papa-closed', 'Ended')}>
          {[
            dates.dateTime(delivery.closedAt),
            delivery.cancelReason,
            delivery.cancelledBy && nameOf(people.get(delivery.cancelledBy)),
          ]
            .filter(Boolean)
            .join(' · ')}
        </Row>
      )}
      <Row icon={FIELD_ICONS.stage} label={t('papa-deal-step', 'Deal')}>
        {delivery.dealStep && steps[delivery.dealStep]}
      </Row>
      {delivery.checkedAt && (
        <Row icon={FIELD_ICONS.date} label={t('papa-checked', 'Papa asked')}>
          {dates.dateTime(delivery.checkedAt)}
        </Row>
      )}
    </PanelSection>
  );
};

/** What went wrong last, with Papa or with the deal. */
const Problems = ({ delivery }: Props) => {
  const { t } = useTranslation('sales');

  if (!delivery.error && !delivery.dealError) return null;

  return (
    <PanelSection title={t('papa-problems', 'Problems')}>
      {delivery.error && (
        <Row icon={IconAlertTriangle} label={t('papa-error', 'Papa')}>
          {delivery.error}
        </Row>
      )}
      {delivery.dealError && (
        <Row icon={IconAlertTriangle} label={t('papa-deal-error', 'Deal')}>
          {delivery.dealError}
        </Row>
      )}
    </PanelSection>
  );
};

/** The delivery as Papa answered last: status, fee, codes, the driver and the deal's step. */
export const DeliveryRows = ({ delivery }: Props) => (
  <>
    <Summary delivery={delivery} />
    <DeliveryMap delivery={delivery} />
    <People delivery={delivery} />
    <History delivery={delivery} />
    <Problems delivery={delivery} />
  </>
);
