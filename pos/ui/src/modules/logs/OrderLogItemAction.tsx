import { CopyIcon, PanelRightOpenIcon, ReceiptTextIcon } from 'lucide-react';
import { useState } from 'react';
import { Command, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { toast } from '@/components/ui/use-toast';
import { filterItemClass } from '@/modules/filter/filterClassNames';
import { RecordTable } from '@/modules/record-table/RecordTable';
import { logReference, type OrderLog } from './orderLogUtils';

const copyReference = async (reference: string) => {
  try {
    await navigator.clipboard.writeText(reference);
    toast({ variant: 'success', description: `${reference} хууллаа` });
  } catch {
    toast({ variant: 'destructive', description: 'Хуулж чадсангүй' });
  }
};

/** The row's menu: the log's detail, its order's detail, and copying its number. */
export const OrderLogItemAction = ({
  log,
  onOpen,
  onOpenOrder,
}: {
  log: OrderLog;
  onOpen: (id: string) => void;
  onOpenOrder: (orderId: string) => void;
}) => {
  const [open, setOpen] = useState(false);
  const reference = logReference(log);
  // A cancelled order is deleted with its cancel, so it has no detail left to open.
  const orderId = log.action === 'cancel' ? null : log.orderId;

  const run = (action: () => void) => () => {
    setOpen(false);
    action();
  };

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverTrigger asChild>
        <RecordTable.MoreButton className="h-full w-full" />
      </PopoverTrigger>
      <PopoverContent
        align="start"
        sideOffset={8}
        className="w-56 overflow-hidden rounded-md bg-background p-0"
      >
        <Command>
          <CommandList className="m-1 max-h-none">
            <CommandItem
              value="detail"
              className={filterItemClass}
              onSelect={run(() => onOpen(log.id))}
            >
              <PanelRightOpenIcon />
              Логийн дэлгэрэнгүй
            </CommandItem>
            <CommandItem
              value="order"
              className={filterItemClass}
              disabled={!orderId}
              onSelect={run(() => {
                if (orderId) onOpenOrder(orderId);
              })}
            >
              <ReceiptTextIcon />
              Захиалгын дэлгэрэнгүй
            </CommandItem>
            <CommandSeparator className="my-1" />
            <CommandItem
              value="copy"
              className={filterItemClass}
              disabled={!reference}
              onSelect={run(() => void copyReference(reference))}
            >
              <CopyIcon />
              Дугаар хуулах
            </CommandItem>
          </CommandList>
        </Command>
      </PopoverContent>
    </Popover>
  );
};
