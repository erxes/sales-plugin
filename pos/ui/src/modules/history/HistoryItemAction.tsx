import {
  PanelRightOpenIcon,
  PrinterIcon,
  ShoppingCartIcon,
  Trash2Icon,
  Undo2Icon,
  type LucideIcon,
} from 'lucide-react';
import { Fragment, useState } from 'react';
import { useNavigate } from 'react-router';
import { Command, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { useConfig } from '@/hooks/useConfig';
import type { OrderRow } from '@/lib/types';
import { cn } from '@/lib/utils';
import { filterItemClass } from '@/modules/filter/filterClassNames';
import { useOpenOrder } from '@/modules/orders/ActiveOrders';
import { PrintReceipt } from '@/modules/receipt/Receipt';
import { RecordTable } from '@/modules/record-table/RecordTable';
import { useHistoryPanel } from './useHistoryPanel';
import { OrderCancel } from './OrderCancel';

type Action = {
  value: string;
  label: string;
  icon: LucideIcon;
  disabled?: boolean;
  destructive?: boolean;
  onSelect: () => void;
};

/** The menu's items; a line sets the ones that change the order apart. */
const ActionList = ({ actions }: { actions: Action[] }) => (
  <Command>
    <CommandList className="m-1 max-h-none">
      {actions.map(({ value, label, icon: Icon, disabled, destructive, onSelect }) => (
        <Fragment key={value}>
          {value === 'return' && <CommandSeparator className="my-1" />}
          <CommandItem
            value={value}
            disabled={disabled}
            onSelect={onSelect}
            className={cn(
              filterItemClass,
              destructive &&
                'text-destructive data-[selected=true]:bg-destructive/10 data-[selected=true]:text-destructive',
            )}
          >
            <Icon />
            {label}
          </CommandItem>
        </Fragment>
      ))}
    </CommandList>
  </Command>
);

/** What can be done to the order from its row, and the dialogs those open. */
const useOrderActions = (order: OrderRow, close: () => void) => {
  const navigate = useNavigate();
  const { choose, dialog } = useOpenOrder(() => void navigate('/'));
  const { isAdmin } = useConfig();
  const [, setPanel] = useHistoryPanel();
  const [printing, setPrinting] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const paid = Boolean(order.paidAt);

  const run = (action: () => void) => () => {
    close();
    action();
  };

  const actions: Action[] = [
    {
      value: 'detail',
      label: 'Дэлгэрэнгүй',
      icon: PanelRightOpenIcon,
      onSelect: run(() => setPanel({ view: 'detail', id: order.id })),
    },
    {
      value: 'active-order',
      label: 'Идэвхтэй захиалга',
      icon: ShoppingCartIcon,
      disabled: paid,
      onSelect: run(() => choose(order.id)),
    },
    {
      value: 'print-receipt',
      label: 'Баримт хэвлэх',
      icon: PrinterIcon,
      disabled: !paid,
      onSelect: run(() => setPrinting(true)),
    },
    {
      value: 'return',
      label: 'Буцаах',
      icon: Undo2Icon,
      disabled: !isAdmin || !paid || order.status === 'return',
      onSelect: run(() => setPanel({ view: 'return', id: order.id })),
    },
    {
      value: 'cancel',
      label: 'Устгах',
      icon: Trash2Icon,
      disabled: paid,
      destructive: true,
      onSelect: run(() => setCancelling(true)),
    },
  ];

  const dialogs = (
    <>
      {dialog}
      {printing && (
        <PrintReceipt orderId={order.id} kind="ebarimt" onDone={() => setPrinting(false)} />
      )}
      <OrderCancel order={order} open={cancelling} onOpenChange={setCancelling} />
    </>
  );

  return { actions, dialogs };
};

/**
 * An order's actions: its detail, open it in the till while unpaid, print its receipt once paid,
 * return it once paid (an admin's to do), or delete it while unpaid.
 */
export const HistoryItemAction = ({ order }: { order: OrderRow }) => {
  const [open, setOpen] = useState(false);
  const { actions, dialogs } = useOrderActions(order, () => setOpen(false));

  return (
    <>
      <Popover open={open} onOpenChange={setOpen}>
        <PopoverTrigger asChild>
          <RecordTable.MoreButton className="h-full w-full" />
        </PopoverTrigger>
        <PopoverContent
          align="start"
          sideOffset={8}
          className="w-56 overflow-hidden rounded-md bg-background p-0"
        >
          <ActionList actions={actions} />
        </PopoverContent>
      </Popover>
      {dialogs}
    </>
  );
};
