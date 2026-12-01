import { IconSoup, IconTruck } from '@tabler/icons-react';
import { Checkbox, cn, Spinner } from 'erxes-ui';
import type { OrderItem } from '@/lib/types';
import { useMarkItem } from './orderChange';

export const KitchenItem = ({ item }: { item: OrderItem }) => {
  const change = useMarkItem();
  const Icon = item.isTake ? IconTruck : IconSoup;
  const isDone = item.status === 'done';

  return (
    <label className="flex cursor-pointer items-start gap-3 px-4 py-2.5 hover:bg-muted/50">
      <span className="flex size-5 flex-none items-center justify-center">
        {change.isPending ? (
          <Spinner size="sm" />
        ) : (
          <Checkbox
            checked={isDone}
            onCheckedChange={() =>
              change.mutate({ id: item.id, status: isDone ? 'confirm' : 'done' })
            }
          />
        )}
      </span>
      <span className="flex min-w-0 flex-1 flex-col gap-0.5">
        <span className="flex items-center gap-1.5">
          <Icon
            className="size-3.5 flex-none text-muted-foreground"
            aria-label={item.isTake ? 'Авч явах' : 'Зааланд'}
          />
          <span className={cn('truncate text-sm', isDone && 'text-muted-foreground line-through')}>
            {item.name}
          </span>
        </span>
        {item.description && (
          <span className="whitespace-pre-wrap text-xs text-muted-foreground">
            {item.description}
          </span>
        )}
      </span>
      <span className="flex-none text-sm font-medium tabular-nums">×{item.quantity}</span>
    </label>
  );
};
