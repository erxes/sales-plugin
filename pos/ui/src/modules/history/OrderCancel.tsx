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
import { activeOrderIdAtom } from '@/store/cart.store';
import { setInitialAtom } from '@/store/order.store';

/** Deletes an unpaid order after asking, with the POS's order password when it has one. */
export const OrderCancel = ({
  order,
  open,
  onOpenChange,
}: {
  order: OrderRow;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) => {
  const { config } = useConfig();
  const queryClient = useQueryClient();
  const activeId = useAtomValue(activeOrderIdAtom);
  const setInitial = useSetAtom(setInitialAtom);
  const [wrong, setWrong] = useState(false);
  const hasPassword = Boolean(config.pos.orderPassword);

  const cancel = useMutation(
    orpc.orders.cancel.mutationOptions({
      onSuccess: async () => {
        onOpenChange(false);

        if (activeId === order.id) setInitial(config.pos.allowTypes[0]);

        await refreshOrders(queryClient);
      },
      onError: (error) => {
        if (error instanceof ORPCError && error.code === 'FORBIDDEN') {
          setWrong(true);

          return;
        }

        onError(error.message);
        onOpenChange(false);
      },
    }),
  );

  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle className="text-destructive">
            Та {order.number} дугаартай захиалгыг устгахдаа итгэлтэй байна уу?
          </AlertDialogTitle>
          <AlertDialogDescription>
            Энэ үйлдлийг буцаах боломжгүй. Энэ нь таны захиалгийг бүрмөсөн устгана
          </AlertDialogDescription>
        </AlertDialogHeader>
        <form
          onSubmit={(event) => {
            event.preventDefault();

            const password = new FormData(event.currentTarget).get('password');

            cancel.mutate({
              id: order.id,
              password: typeof password === 'string' ? password : undefined,
            });
          }}
        >
          {hasPassword && (
            <div>
              <Label htmlFor={`cancel-pass-${order.id}`}>Нууц үг</Label>
              <Input
                id={`cancel-pass-${order.id}`}
                type="password"
                name="password"
                autoComplete="off"
                className="my-1 block"
              />
              <div className={wrong ? 'text-destructive' : 'text-muted-foreground'}>
                Баталгаажуулах нууц {wrong && 'зөв'} үгээ оруулана уу
              </div>
            </div>
          )}
          <AlertDialogFooter className="pt-6">
            <AlertDialogCancel>Болих</AlertDialogCancel>
            <Button variant="destructive" type="submit" loading={cancel.isPending}>
              Устгах
            </Button>
          </AlertDialogFooter>
        </form>
      </AlertDialogContent>
    </AlertDialog>
  );
};
