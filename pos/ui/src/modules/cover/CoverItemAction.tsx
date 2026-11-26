import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2Icon,
  CloudUploadIcon,
  PencilIcon,
  PrinterIcon,
  Trash2Icon,
  type LucideIcon,
} from 'lucide-react';
import { useState } from 'react';
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import { Command, CommandItem, CommandList, CommandSeparator } from '@/components/ui/command';
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover';
import { onError, toast } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import type { Cover } from '@/lib/types';
import { cn } from '@/lib/utils';
import { filterItemClass } from '@/modules/filter/filterClassNames';
import { RecordTable } from '@/modules/record-table/RecordTable';

type Sure = 'confirm' | 'delete';

const SURE_TEXT: Record<Sure, { title: string; description: string; ok: string; done: string }> = {
  confirm: {
    title: 'Хаалтыг баталгаажуулах уу?',
    description: 'Баталгаажуулсан хаалтыг дахин өөрчлөх боломжгүй.',
    ok: 'Баталгаажуулах',
    done: 'Хаалт баталгаажлаа',
  },
  delete: {
    title: 'Хаалтыг устгах уу?',
    description: 'Энэ үйлдлийг буцаах боломжгүй. Хаалт бүрмөсөн устгагдана.',
    ok: 'Устгах',
    done: 'Хаалт устлаа',
  },
};

const dialogButtonClass = 'h-8 rounded px-3 text-[13px] font-semibold';

/** Confirms or deletes the cash-up once asked: neither can be undone on the till. */
const useSure = (cover: Cover, onDone: () => void) => {
  const queryClient = useQueryClient();

  const options = (sure: Sure) => ({
    onSuccess: async () => {
      toast({ variant: 'success', description: SURE_TEXT[sure].done });
      onDone();
      await queryClient.invalidateQueries({ queryKey: orpc.covers.key() });
    },
    onError: ({ message }: Error) => onError(message),
  });

  const confirm = useMutation(orpc.covers.confirm.mutationOptions(options('confirm')));
  const remove = useMutation(orpc.covers.remove.mutationOptions(options('delete')));

  return {
    run: (sure: Sure) => (sure === 'delete' ? remove : confirm).mutate({ id: cover.id }),
    pending: confirm.isPending || remove.isPending,
  };
};

const SureDialog = ({
  cover,
  sure,
  onClose,
}: {
  cover: Cover;
  sure: Sure | null;
  onClose: () => void;
}) => {
  const { run, pending } = useSure(cover, onClose);

  return (
    <AlertDialog open={Boolean(sure)} onOpenChange={(open) => !open && onClose()}>
      {sure && (
        <AlertDialogContent className="border bg-background shadow-lg sm:rounded-lg">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-lg">{SURE_TEXT[sure].title}</AlertDialogTitle>
            <AlertDialogDescription className="text-sm">
              {SURE_TEXT[sure].description}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter className="pt-2">
            <AlertDialogCancel className={cn(dialogButtonClass, 'mt-0')}>Болих</AlertDialogCancel>
            <Button
              type="button"
              variant={sure === 'delete' ? 'destructive' : 'default'}
              className={dialogButtonClass}
              loading={pending}
              onClick={() => run(sure)}
            >
              {SURE_TEXT[sure].ok}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      )}
    </AlertDialog>
  );
};

type Action = 'print' | 'edit' | 'resend' | Sure;

/** The menu's items, each off while the cash-up's state rules it out. */
const ActionList = ({
  cover,
  resending,
  onAction,
}: {
  cover: Cover;
  resending: boolean;
  onAction: (action: Action) => void;
}) => {
  const confirmed = cover.status === 'confirm';

  const waiting = cover.details.some((detail) =>
    detail.terminalResults.some((result) => result.response === undefined),
  );

  const items: { action: Action; icon: LucideIcon; label: string; disabled: boolean }[] = [
    { action: 'print', icon: PrinterIcon, label: 'Хэвлэх', disabled: !confirmed },
    { action: 'edit', icon: PencilIcon, label: 'Өөрчлөх', disabled: confirmed },
    {
      action: 'confirm',
      icon: CheckCircle2Icon,
      label: cover.status === 'reconf' ? 'Дахин баталгаажуулах' : 'Баталгаажуулах',
      disabled: confirmed || waiting,
    },
    {
      action: 'resend',
      icon: CloudUploadIcon,
      label: 'erxes рүү дахин илгээх',
      disabled: !confirmed || cover.syncState === 'synced' || resending,
    },
  ];

  return (
    <CommandList className="m-1 max-h-none">
      {items.map((item) => (
        <CommandItem
          key={item.action}
          value={item.action}
          className={filterItemClass}
          disabled={item.disabled}
          onSelect={() => onAction(item.action)}
        >
          <item.icon />
          {item.label}
        </CommandItem>
      ))}
      <CommandSeparator className="my-1" />
      <CommandItem
        value="delete"
        className={cn(
          filterItemClass,
          'text-destructive data-[selected=true]:bg-destructive/10 data-[selected=true]:text-destructive',
        )}
        disabled={confirmed}
        onSelect={() => onAction('delete')}
      >
        <Trash2Icon />
        Устгах
      </CommandItem>
    </CommandList>
  );
};

/**
 * A cash-up's actions: print it once confirmed; change, confirm or delete it until then. One
 * still waiting on a terminal it asked to settle can't be confirmed. A confirmed one erxes hasn't
 * taken yet can be sent again.
 */
export const CoverItemAction = ({
  cover,
  onOpen,
  onPrint,
}: {
  cover: Cover;
  onOpen: (id: string) => void;
  onPrint: (id: string) => void;
}) => {
  const queryClient = useQueryClient();
  const [open, setOpen] = useState(false);
  const [sure, setSure] = useState<Sure | null>(null);

  // Sends what waits for erxes now, a confirmed cash-up it hasn't taken among it.
  const resend = useMutation(
    orpc.sync.now.mutationOptions({
      onSuccess: () => queryClient.invalidateQueries({ queryKey: orpc.covers.key() }),
      onError: ({ message }) => onError(message),
    }),
  );

  const onAction = (action: Action) => {
    setOpen(false);

    if (action === 'print') onPrint(cover.id);
    else if (action === 'edit') onOpen(cover.id);
    else if (action === 'resend') resend.mutate({});
    else setSure(action);
  };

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
          <Command>
            <ActionList cover={cover} resending={resend.isPending} onAction={onAction} />
          </Command>
        </PopoverContent>
      </Popover>
      <SureDialog cover={cover} sure={sure} onClose={() => setSure(null)} />
    </>
  );
};
