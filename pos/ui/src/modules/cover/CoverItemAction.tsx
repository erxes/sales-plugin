import { useMutation, useQueryClient } from '@tanstack/react-query';
import { MoreHorizontalIcon } from 'lucide-react';
import { useState } from 'react';
import { Link } from 'react-router';
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { ScrollArea } from '@/components/ui/scroll-area';
import { Sheet, SheetContent, SheetTitle } from '@/components/ui/sheet';
import { onError, toast } from '@/components/ui/use-toast';
import { orpc } from '@/lib/orpc';
import type { Cover } from '@/lib/types';
import { PrintPortal } from '@/modules/receipt/PrintPortal';
import { CoverReceipt } from './CoverReceipt';

/** The confirmed cash-up's receipt in a side sheet, printed from there. */
const ReceiptSheet = ({
  cover,
  open,
  onOpenChange,
}: {
  cover: Cover;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const [printing, setPrinting] = useState(false);

  return (
    <Sheet open={open} onOpenChange={onOpenChange}>
      <SheetContent closable className="flex flex-col overflow-hidden p-4 sm:max-w-xs">
        <SheetTitle className="sr-only">Хаалтын баримт</SheetTitle>
        <div className="flex-auto overflow-hidden">
          <ScrollArea className="h-full">
            <CoverReceipt cover={cover} />
            <Button onClick={() => setPrinting(true)} className="mt-2 w-full text-xs" size="sm">
              Хэвлэх
            </Button>
          </ScrollArea>
        </div>
        {printing && (
          <PrintPortal onDone={() => setPrinting(false)}>
            <CoverReceipt cover={cover} />
          </PrintPortal>
        )}
      </SheetContent>
    </Sheet>
  );
};

/** Asks before a cash-up is confirmed or deleted: neither can be undone on the till. */
const Sure = ({ deleting, onSure }: { deleting: boolean; onSure: () => void }) => (
  <AlertDialogContent>
    <AlertDialogHeader>
      <AlertDialogTitle>Та үнэхээр итгэлтэй байна уу?</AlertDialogTitle>
      <AlertDialogDescription>
        Энэ үйлдлийг буцаах боломжгүй. Энэ нь таны хаалтыг бүрмөсөн{' '}
        {deleting ? 'устгана' : 'баталгаажуулна'}
      </AlertDialogDescription>
    </AlertDialogHeader>
    <AlertDialogFooter>
      <AlertDialogCancel>Цуцлах</AlertDialogCancel>
      <AlertDialogAction variant={deleting ? 'destructive' : 'default'} onClick={onSure}>
        Үргэлжлүүлэх
      </AlertDialogAction>
    </AlertDialogFooter>
  </AlertDialogContent>
);

/**
 * A cash-up's actions: print it once confirmed; change, confirm or delete it until then. One
 * still waiting on a terminal it asked to settle can't be confirmed. A confirmed one erxes hasn't
 * taken yet can be sent again.
 */
export const CoverItemAction = ({ cover }: { cover: Cover }) => {
  const queryClient = useQueryClient();
  const [actionType, setActionType] = useState<'confirm' | 'delete'>('confirm');
  const [openSheet, setOpenSheet] = useState(false);
  const refresh = () => queryClient.invalidateQueries({ queryKey: orpc.covers.key() });
  const options = { onSuccess: refresh, onError: ({ message }: Error) => onError(message) };
  const confirm = useMutation(orpc.covers.confirm.mutationOptions(options));
  // Sends what waits for erxes now, a confirmed cash-up it hasn't taken among it.
  const resend = useMutation(orpc.sync.now.mutationOptions(options));

  const remove = useMutation(
    orpc.covers.remove.mutationOptions({
      ...options,
      onSuccess: async () => {
        toast({ description: 'Амжилттай устлаа' });
        await refresh();
      },
    }),
  );

  const confirmed = cover.status === 'confirm';

  const waiting = cover.details.some((detail) =>
    detail.terminalResults.some((result) => result.response === undefined),
  );

  return (
    <>
      <AlertDialog>
        <DropdownMenu>
          <DropdownMenuTrigger asChild>
            <Button variant="ghost" className="h-8 w-8 p-0">
              <span className="sr-only">Open menu</span>
              <MoreHorizontalIcon className="h-4 w-4" />
            </Button>
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            <DropdownMenuLabel>Үйлдэлүүд</DropdownMenuLabel>
            <DropdownMenuItem disabled={!confirmed} onClick={() => setOpenSheet(true)}>
              Хэвлэх
            </DropdownMenuItem>
            <DropdownMenuItem asChild={!confirmed} disabled={confirmed}>
              {confirmed ? 'Өөрчлөх' : <Link to={`/cover/detail?id=${cover.id}`}>Өөрчлөх</Link>}
            </DropdownMenuItem>
            <AlertDialogTrigger
              asChild
              onClick={() => setActionType('confirm')}
              disabled={confirmed || waiting}
            >
              <DropdownMenuItem>Баталгаажуулах</DropdownMenuItem>
            </AlertDialogTrigger>
            <DropdownMenuItem
              disabled={!confirmed || cover.syncState === 'synced' || resend.isPending}
              onClick={() => resend.mutate({})}
            >
              erxes рүү дахин илгээх
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <AlertDialogTrigger
              asChild
              onClick={() => setActionType('delete')}
              disabled={confirmed}
            >
              <DropdownMenuItem className="text-destructive">Устгах</DropdownMenuItem>
            </AlertDialogTrigger>
          </DropdownMenuContent>
        </DropdownMenu>
        <Sure
          deleting={actionType === 'delete'}
          onSure={() => (actionType === 'delete' ? remove : confirm).mutate({ id: cover.id })}
        />
      </AlertDialog>
      <ReceiptSheet cover={cover} open={openSheet} onOpenChange={setOpenSheet} />
    </>
  );
};
