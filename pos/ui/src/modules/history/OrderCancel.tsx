import { ORPCError } from '@orpc/client';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtomValue, useSetAtom } from 'jotai';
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
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { onError } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { OrderRow } from '@/lib/types';
import { cn } from '@/lib/utils';
import { activeOrderIdAtom } from '@/store/cart.store';
import { setInitialAtom } from '@/store/order.store';
import { useHistoryPanel } from './useHistoryPanel';

const BUTTON_CLASS = 'mt-0 h-8 rounded px-3 text-[13px] font-semibold';

/** Deletes an unpaid order once the cashier confirms, with the POS's order password if it has one. */
const useCancel = (order: OrderRow, close: () => void) => {
  const { config } = useConfig();
  const queryClient = useQueryClient();
  const activeId = useAtomValue(activeOrderIdAtom);
  const setInitial = useSetAtom(setInitialAtom);
  const [panel, setPanel] = useHistoryPanel();
  const [wrong, setWrong] = useState(false);

  const cancel = useMutation(
    orpc.orders.cancel.mutationOptions({
      onSuccess: async () => {
        close();

        if (activeId === order.id) setInitial(config.pos.allowTypes[0]);

        if (panel?.id === order.id) setPanel(null);

        await refreshOrders(queryClient);
      },
      onError: (error) => {
        if (error instanceof ORPCError && error.code === 'FORBIDDEN') {
          setWrong(true);

          return;
        }

        onError(error.message);
        close();
      },
    }),
  );

  return { cancel, wrong, setWrong, hasPassword: Boolean(config.pos.orderPassword) };
};

const PasswordField = ({ wrong, onChange }: { wrong: boolean; onChange: () => void }) => (
  <div className="grid gap-2">
    <Label
      htmlFor="cancel-password"
      className="font-mono text-xs font-semibold uppercase leading-none text-zinc-400 dark:text-zinc-500"
    >
      Нууц үг
    </Label>
    <Input
      id="cancel-password"
      type="password"
      name="password"
      autoComplete="off"
      autoFocus
      aria-invalid={wrong || undefined}
      className="h-8 rounded-sm border-0 px-3 text-[13px] shadow-xs aria-invalid:shadow-focus-destructive"
      onChange={onChange}
    />
    <p className={cn('text-xs', wrong ? 'text-destructive' : 'text-muted-foreground')}>
      {wrong ? 'Нууц үг буруу байна' : 'Баталгаажуулах нууц үгээ оруулна уу'}
    </p>
  </div>
);

/** Asks before deleting an unpaid order; the hub checks the order password. */
export const OrderCancel = ({
  order,
  open,
  onOpenChange,
}: {
  order: OrderRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { cancel, wrong, setWrong, hasPassword } = useCancel(order, () => onOpenChange(false));

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent className="border shadow-lg sm:rounded-lg">
        <AlertDialogHeader>
          <AlertDialogTitle className="text-lg">
            <span className="tabular-nums">{order.number}</span> дугаартай захиалгыг устгах уу?
          </AlertDialogTitle>
          <AlertDialogDescription className="text-sm">
            Энэ үйлдлийг буцаах боломжгүй. Захиалга бүрмөсөн устгагдана.
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form
          className="grid gap-4"
          onSubmit={(event) => {
            event.preventDefault();

            const password = new FormData(event.currentTarget).get('password');

            cancel.mutate({
              id: order.id,
              password: typeof password === 'string' ? password : undefined,
            });
          }}
        >
          {hasPassword && <PasswordField wrong={wrong} onChange={() => setWrong(false)} />}
          <AlertDialogFooter className="pt-2">
            <AlertDialogCancel className={BUTTON_CLASS}>Болих</AlertDialogCancel>
            <Button
              variant="destructive"
              type="submit"
              loading={cancel.isPending}
              className={BUTTON_CLASS}
            >
              Устгах
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
};
