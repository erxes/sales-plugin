import { IconCheck, IconLayoutSidebarRightExpand } from '@tabler/icons-react';
import { DropdownMenu, RecordTable } from 'erxes-ui';
import type { Order } from '@/lib/types';
import { useMarkReady } from './orderChange';
import { useKitchenPanel } from './useKitchenPanel';

export const KitchenItemAction = ({ order }: { order: Order }) => {
  const [, setOrderId] = useKitchenPanel();
  const { markReady, isPending } = useMarkReady(order.id);

  return (
    <DropdownMenu>
      <DropdownMenu.Trigger
        render={<RecordTable.MoreButton className="h-full w-full" aria-label="Үйлдэл" />}
      />
      <DropdownMenu.Content align="start">
        <DropdownMenu.Item onClick={() => void setOrderId(order.id)}>
          <IconLayoutSidebarRightExpand />
          Дэлгэрэнгүй
        </DropdownMenu.Item>
        <DropdownMenu.Item disabled={isPending} onClick={markReady}>
          <IconCheck />
          Бэлэн болгох
        </DropdownMenu.Item>
      </DropdownMenu.Content>
    </DropdownMenu>
  );
};
