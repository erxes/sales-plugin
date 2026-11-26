import { useQuery } from '@tanstack/react-query';
import { HistoryIcon, InfoIcon, PackageIcon, ReceiptTextIcon } from 'lucide-react';
import { type ReactNode, useState } from 'react';
import { Skeleton } from '@/components/ui/skeleton';
import { useConfig } from '@/hooks/useConfig';
import { orpc } from '@/lib/orpc';
import type { Order, Receipt } from '@/lib/types';
import { RecordSidePanel } from '@/modules/record-side-panel/RecordSidePanel';
import type { RecordSidePanelTab } from '@/modules/record-side-panel/RecordSidePanelTabs';
import { OrderChangeLogs } from './OrderChangeLogs';
import { OrderItems } from './OrderItems';
import { OrderOverview } from './OrderOverview';
import { OrderPanelShell, PanelAvatar, PanelLoading } from './OrderPanelShell';
import { OrderReceipts } from './OrderReceipts';

const Scroll = ({ children }: { children: ReactNode }) => (
  <div className="min-h-0 flex-1 overflow-y-auto px-3 pb-3">{children}</div>
);

/** The panel's tabs: the overview, the lines, the receipts, and for admins the change log. */
const orderTabs = (
  order: Order | undefined,
  receipts: Receipt[],
  isAdmin: boolean,
): RecordSidePanelTab[] => [
  {
    value: 'detail',
    label: 'Дэлгэрэнгүй',
    icon: InfoIcon,
    content: order ? <OrderOverview order={order} /> : <PanelLoading />,
  },
  {
    value: 'items',
    label: 'Бараа',
    icon: PackageIcon,
    count: order?.items.length,
    content: order ? (
      <Scroll>
        <OrderItems items={order.items} />
      </Scroll>
    ) : (
      <PanelLoading />
    ),
  },
  {
    value: 'receipts',
    label: 'И-баримт',
    icon: ReceiptTextIcon,
    count: receipts.length,
    content: (
      <Scroll>
        <OrderReceipts receipts={receipts} />
      </Scroll>
    ),
  },
  ...(isAdmin && order
    ? [
        {
          value: 'activity',
          label: 'Түүх',
          icon: HistoryIcon,
          content: (
            <Scroll>
              <OrderChangeLogs orderId={order.id} />
            </Scroll>
          ),
        },
      ]
    : []),
];

const OrderDetailContent = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const { isAdmin } = useConfig();
  const [tab, setTab] = useState('detail');
  const { data: order } = useQuery(orpc.orders.detail.queryOptions({ input: { id } }));

  const { data: receipts = [] } = useQuery(
    orpc.receipts.ofOrder.queryOptions({ input: { orderId: id } }),
  );

  return (
    <RecordSidePanel.Layout
      header={
        <RecordSidePanel.Header
          avatar={
            <PanelAvatar>
              <ReceiptTextIcon className="size-4" aria-hidden="true" />
            </PanelAvatar>
          }
          title={
            order ? (
              <span className="tabular-nums">{order.number}</span>
            ) : (
              <Skeleton className="h-4 w-32" />
            )
          }
          onClose={onClose}
        />
      }
      tabs={orderTabs(order, receipts, isAdmin)}
      value={tab}
      onValueChange={setTab}
    />
  );
};

/**
 * An order's side panel: its overview, lines, eBarimt receipts and, for admins, its change log.
 * Nothing while `id` is null.
 */
export const OrderDetail = ({ id, onClose }: { id: string | null; onClose: () => void }) => {
  if (!id) return null;

  return (
    <OrderPanelShell>
      <OrderDetailContent key={id} id={id} onClose={onClose} />
    </OrderPanelShell>
  );
};
