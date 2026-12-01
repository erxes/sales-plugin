import {
  IconAlarm,
  IconArmchair,
  IconChefHat,
  IconCircleDot,
  IconClock,
  IconNote,
  IconPackage,
  IconTag,
} from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { PanelSection, ScrollArea, Skeleton } from 'erxes-ui';
import { orpc } from '@/lib/orpc';
import type { Order } from '@/lib/types';
import { StatusBadge, TypeBadge } from '@/modules/history/OrderBadges';
import { PanelEmpty, PanelLoading, ReadField, SidePanelHeader } from '@/modules/records/SidePanel';
import { KitchenItem } from './KitchenItem';
import { linesToMake, noteOf, useSlotName } from './kitchenOrder';
import { ReadyButton } from './ReadyButton';
import { TimerBadge } from './TimerBadge';

const KitchenOverview = ({ order }: { order: Order }) => {
  const slot = useSlotName(order.slotCode);

  return (
    <PanelSection title="Ерөнхий">
      <ReadField icon={IconCircleDot} label="Төлөв">
        <StatusBadge status={order.status} />
      </ReadField>
      <ReadField icon={IconTag} label="Төрөл">
        <TypeBadge type={order.type} />
      </ReadField>
      <ReadField icon={IconArmchair} label="Ширээ">
        {slot}
      </ReadField>
      <ReadField icon={IconClock} label="Хугацаа">
        <TimerBadge date={order.dueAt ?? order.updatedAt} isDueDate={Boolean(order.dueAt)} />
      </ReadField>
      {order.isPre && (
        <ReadField icon={IconAlarm} label="Урьдчилсан">
          Тийм
        </ReadField>
      )}
      <ReadField icon={IconNote} label="Тайлбар">
        {noteOf(order)}
      </ReadField>
    </PanelSection>
  );
};

const KitchenItems = ({ order }: { order: Order }) => {
  const lines = linesToMake(order);

  return (
    <PanelSection title={`Бараа ${lines.length}`}>
      {lines.length ? (
        <div className="divide-y">
          {lines.map((item) => (
            <KitchenItem key={item.id} item={item} />
          ))}
        </div>
      ) : (
        <PanelEmpty icon={IconPackage}>Бараа алга</PanelEmpty>
      )}
    </PanelSection>
  );
};

export const KitchenOrderPanel = ({ id, onClose }: { id: string; onClose: () => void }) => {
  const { data: order } = useQuery(orpc.orders.detail.queryOptions({ input: { id } }));

  return (
    <>
      <SidePanelHeader
        icon={IconChefHat}
        title={
          order ? (
            <span className="truncate tabular-nums">{order.number}</span>
          ) : (
            <Skeleton className="h-4 w-32" />
          )
        }
        actions={order && order.status !== 'done' && <ReadyButton id={order.id} />}
        onClose={onClose}
      />
      <ScrollArea className="min-h-0 flex-1">
        {order ? (
          <>
            <KitchenOverview order={order} />
            <KitchenItems order={order} />
          </>
        ) : (
          <PanelLoading />
        )}
      </ScrollArea>
    </>
  );
};
