import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useAtomValue, useSetAtom } from 'jotai';
import { type ReactNode, useEffect, useState } from 'react';
import { Button } from '@/components/ui/button';
import {
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { onError } from '@/components/ui/use-toast';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { BillType } from '@/lib/types';
import { buyerAtom, setInitialAtom } from '@/store/order.store';
import { PrintReceipt } from '@/modules/receipt/Receipt';

const isBillType = (value: string): value is NonNullable<BillType> =>
  value === 'person' || value === 'company' || value === 'inner';

/** A person's or a company's receipt, the company's registration number, and the inner one. */
const BillChoice = ({
  billType,
  onBillType,
  registerNumber,
  onRegisterNumber,
  inner,
}: {
  billType: NonNullable<BillType>;
  onBillType: (type: NonNullable<BillType>) => void;
  registerNumber: string;
  onRegisterNumber: (value: string) => void;
  inner: ReactNode;
}) => (
  <div className="space-y-3 h-36 min-h-fit">
    <RadioGroup
      className="flex items-center justify-between pb-4 pt-3"
      value={billType}
      onValueChange={(value) => isBillType(value) && onBillType(value)}
    >
      <div className="flex items-center space-x-2">
        <RadioGroupItem value="person" id="bill-person" />
        <Label htmlFor="bill-person">Хувь хүн</Label>
      </div>
      <div className="flex items-center space-x-2">
        <RadioGroupItem value="company" id="bill-company" />
        <Label htmlFor="bill-company">Байгууллага</Label>
      </div>
      {inner}
    </RadioGroup>
    {billType === 'company' && (
      <div className="space-y-1">
        <Label htmlFor="bill-register">Байгууллагын регистр</Label>
        <Input
          id="bill-register"
          inputMode="numeric"
          placeholder="1234567"
          value={registerNumber}
          onChange={(event) => onRegisterNumber(event.target.value.replace(/\D/g, ''))}
        />
      </div>
    )}
  </div>
);

/** Settles the order, then closes the dialog and prints its receipt. */
const useSettle = (setOpen: (open: boolean) => void, setPrinting: (id: string) => void) => {
  const queryClient = useQueryClient();

  return useMutation(
    orpc.orders.settle.mutationOptions({
      onSuccess: async (paid) => {
        await refreshOrders(queryClient);
        setOpen(false);
        setPrinting(paid.id);
      },
      onError: ({ message }) => onError(message),
    }),
  );
};

/** Once paid in full: the buyer's eBarimt receipt (a person's or a company's), then it prints. */
export const Ebarimt = () => {
  const { order, unpaid } = useActiveOrder();
  const { config } = useConfig();
  const setInitial = useSetAtom(setInitialAtom);
  const [open, setOpen] = useState(false);
  const buyer = useAtomValue(buyerAtom);

  const companyCode =
    buyer?.kind === 'company' && /^\d{7,12}$/.test(buyer.code ?? '') ? buyer.code : null;
  // A company buyer gets a company's receipt, under its registration number.

  const [billType, setBillType] = useState<NonNullable<BillType>>(
    companyCode ? 'company' : 'person',
  );

  const [registerNumber, setRegisterNumber] = useState(companyCode ?? '');
  const [printing, setPrinting] = useState<string | null>(null);
  const ready = Boolean(order && order.totalAmount > 0 && unpaid === 0);

  useEffect(() => {
    if (ready) setOpen(true);
  }, [ready]);

  const settle = useSettle(setOpen, setPrinting);

  if (!order) return null;

  const print = (type: NonNullable<BillType>) =>
    settle.mutate({
      id: order.id,
      billType: type,
      registerNumber: type === 'company' ? registerNumber : null,
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="font-bold bg-green-500 hover:bg-green-400" size="lg" disabled={!ready}>
          Баримт хэвлэх
        </Button>
      </DialogTrigger>
      <DialogContent>
        <DialogHeader>
          <DialogTitle>Төлбөрийн баримт авах</DialogTitle>
        </DialogHeader>
        <BillChoice
          billType={billType}
          onBillType={setBillType}
          registerNumber={registerNumber}
          onRegisterNumber={setRegisterNumber}
          inner={
            config.pos.issueEbarimt ? null : (
              <Button
                className="h-auto self-end bg-warning px-4 py-2 font-bold hover:bg-warning/90"
                loading={settle.isPending && settle.variables.billType === 'inner'}
                onClick={() => print('inner')}
              >
                Түр баримт
              </Button>
            )
          }
        />
        <DialogFooter>
          <Button
            disabled={billType === 'company' && registerNumber.length < 7}
            onClick={() => print(billType)}
            loading={settle.isPending}
            className="font-semibold"
          >
            Баримт хэвлэх
          </Button>
        </DialogFooter>
      </DialogContent>
      {printing && (
        <PrintReceipt
          orderId={printing}
          kind="ebarimt"
          onDone={() => {
            setPrinting(null);
            setInitial(config.pos.allowTypes[0]);
          }}
        />
      )}
    </Dialog>
  );
};
