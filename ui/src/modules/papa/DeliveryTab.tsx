import { IconTruckDelivery } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PanelSection, Spinner, type TRecordSlotProps } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { EmptyState, ErrorState } from '~/components/States.tsx';
import { useMe } from '~/lib/me.ts';
import type { PapaDelivery, PosOrderDetail } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';
import { useOrder } from '@/pos/record/posRecords.ts';
import { canQuote, LiveActions, SendAction } from './DeliveryActions.tsx';
import { DeliveryRows } from './DeliveryRows.tsx';
import { OrderRows } from './OrderRows.tsx';
import { QuoteAction } from './QuoteAction.tsx';

/** A driver has it: the map follows them. */
const MOVING = ['CONFIRM', 'CREATING_SHIPPING', 'START'];

const REFETCH_MS = 30_000;

/** The step staff take next: price it, send it, or act on what Papa holds. */
const NextStep = ({
  order,
  delivery,
}: {
  order: PosOrderDetail;
  delivery: PapaDelivery | null;
}) => {
  const { t } = useTranslation('sales');

  if (delivery?.status === 'QUOTED' || (delivery?.status === 'FAILED' && !canQuote(delivery))) {
    return (
      <PanelSection title={t('papa-send', 'Send to Papa')}>
        <div className="flex flex-col gap-4 p-3">
          <SendAction order={order} delivery={delivery} />
          {delivery.status === 'QUOTED' && <QuoteAction order={order} delivery={delivery} />}
        </div>
      </PanelSection>
    );
  }

  return (
    <PanelSection title={t('actions', 'Actions')}>
      <div className="flex flex-col gap-3 p-3">
        {canQuote(delivery) && <QuoteAction order={order} delivery={delivery} />}
        {delivery && <LiveActions delivery={delivery} />}
      </div>
    </PanelSection>
  );
};

const Delivery = ({ order }: { order: PosOrderDetail }) => {
  const { t } = useTranslation('sales');
  const me = useMe();

  const delivery = useQuery({
    ...orpc.papa.delivery.queryOptions({ input: { orderId: order.id } }),
    // While a driver is on it, the job's news shows without reloading.
    refetchInterval: (query) =>
      MOVING.includes(query.state.data?.status ?? '') ? REFETCH_MS : false,
  });

  if (delivery.error)
    return <ErrorState error={delivery.error} retry={() => void delivery.refetch()} />;

  if (delivery.data === undefined) return <Spinner area="lg" />;

  return (
    <>
      {delivery.data ? (
        <DeliveryRows delivery={delivery.data} />
      ) : (
        <EmptyState
          icon={<IconTruckDelivery />}
          title={t('papa-not-yet', 'Not sent to Papa yet')}
          description={t('papa-not-yet-hint', 'Get a price, then send it; Papa finds a driver.')}
        />
      )}
      <OrderRows order={order} />
      {me.can('papa.send') && <NextStep order={order} delivery={delivery.data} />}
    </>
  );
};

/** The POS order's Delivery tab: its Papa delivery, for delivery orders. */
export const OrderDeliveryTab = ({ contentId }: TRecordSlotProps) => {
  const { t } = useTranslation('sales');
  const order = useOrder(contentId);

  if (order.error) return <ErrorState error={order.error} retry={() => void order.refetch()} />;

  if (!order.data) return <Spinner area="lg" />;

  if (order.data.type !== 'delivery') {
    return (
      <EmptyState
        icon={<IconTruckDelivery />}
        title={t('papa-only-delivery', 'Only delivery orders go to Papa')}
      />
    );
  }

  return <Delivery order={order.data} />;
};
