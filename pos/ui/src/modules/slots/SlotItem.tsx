import { IconDots } from '@tabler/icons-react';
import { Button, DropdownMenu, cn } from 'erxes-ui';
import type { OrderRow, Slot } from '@/lib/types';
import { SlotActions, type SlotActionsApi } from './SlotActions';
import { type SlotStatus, slotStatusOf } from './slotStatuses';

export const SlotItem = ({
  table,
  orders,
  status,
  actions,
}: {
  table: Slot;
  orders: OrderRow[];
  status: SlotStatus;
  actions: SlotActionsApi;
}) => {
  const name = table.name || table.code;
  const active = actions.slotCode === table.code;
  const menuOnly = Boolean(actions.activeId) || orders.length > 0;
  const { label, dotClassName } = slotStatusOf(status);

  const tableButton = (
    <Button
      variant="ghost"
      aria-pressed={active}
      onClick={menuOnly ? undefined : () => actions.toggle(table.code)}
      className="min-w-0 flex-1 justify-start"
    >
      <span className={cn('size-1.5 shrink-0 rounded-full', dotClassName)} aria-hidden />
      <span className="min-w-0 shrink-0 truncate">{name}</span>
      {status !== 'available' && (
        <span className="ml-auto hidden min-w-0 truncate text-xs font-normal text-muted-foreground group-hover/slot:hidden xl:block">
          {label}
        </span>
      )}
      {menuOnly && <IconDots className="hidden text-muted-foreground group-hover/slot:block" />}
    </Button>
  );

  return (
    <div
      title={`${name} · ${label}`}
      className={cn(
        'group/slot flex shrink-0 items-center rounded',
        active && 'bg-primary/10 text-primary-text',
      )}
    >
      <SlotActions table={table} orders={orders} status={status} actions={actions}>
        {menuOnly ? (
          <DropdownMenu.Trigger render={tableButton} />
        ) : (
          <>
            {tableButton}
            <DropdownMenu.Trigger
              render={
                <Button
                  size="icon"
                  variant="ghost"
                  aria-label={`${name} · Үйлдлүүд`}
                  className="size-6 flex-none opacity-0 focus-visible:opacity-100 group-hover/slot:opacity-100 data-popup-open:opacity-100"
                />
              }
            >
              <IconDots />
            </DropdownMenu.Trigger>
          </>
        )}
      </SlotActions>
    </div>
  );
};
