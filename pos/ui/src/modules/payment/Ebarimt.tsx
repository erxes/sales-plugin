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
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { onError, toast } from '@/components/ui/use-toast';
import { useActiveOrder } from '@/hooks/useActiveOrder';
import { useConfig } from '@/hooks/useConfig';
import { useHotkey } from '@/hooks/useHotkey';
import { orpc, refreshOrders } from '@/lib/orpc';
import type { BillType } from '@/lib/types';
import { buyerAtom, setInitialAtom } from '@/store/order.store';
import { PrintReceipt } from '@/modules/receipt/Receipt';
import { CheckRegister, useCompanyCheck } from './CheckRegister';

const isBillType = (value: string): value is NonNullable<BillType> =>
  value === 'person' || value === 'company' || value === 'inner';

/** A person's or a company's receipt (F10), the company's registration number, and the inner one. */
const BillChoice = ({
  billType,
  onBillType,
  check,
  inner,
}: {
  billType: NonNullable<BillType>;
  onBillType: (type: NonNullable<BillType>) => void;
  check: ReturnType<typeof useCompanyCheck>;
  inner: ReactNode;
}) => {
  useHotkey('F10', () => onBillType('company'));

  return (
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
          <Label htmlFor="bill-company">
            Байгууллага <kbd className="rounded-sm bg-neutral-200/70 px-1 text-xs">F10</kbd>
          </Label>
        </div>
        {inner}
      </RadioGroup>
      {billType === 'company' && <CheckRegister check={check} />}
    </div>
  );
};

/**
 * Settles the order, then closes the dialog and prints its receipt. A receipt PosAPI refused or
 * never got leaves the sale paid: the cashier is told, and sends it again from history.
 */
const useSettle = (setOpen: (open: boolean) => void, setPrinting: (id: string) => void) => {
  const queryClient = useQueryClient();

  return useMutation(
    orpc.orders.settle.mutationOptions({
      onSuccess: async (paid) => {
        await refreshOrders(queryClient);

        const issued = await queryClient.query(
          orpc.receipts.ofOrder.queryOptions({ input: { orderId: paid.id } }),
        );

        const failed = issued.find((receipt) => receipt.status === 'failed');

        if (failed) {
          onError(`И-баримт гарсангүй: ${failed.error ?? ''}. Түүхээс дахин илгээнэ үү.`);
        } else {
          toast({
            variant: 'success',
            title: 'Төлбөр амжилттай төлөгдлөө',
            description: `Захиалга #${paid.number.split('_')[1] ?? paid.number}`,
          });
        }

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

  // A company buyer gets a company's receipt, under its registration number.
  const companyCode =
    buyer?.kind === 'company' && /^\d{7,12}$/.test(buyer.code ?? '') ? buyer.code : null;

  // A customer whose code is 8 digits has it as their eBarimt consumer number.
  const consumerNo =
    buyer?.kind === 'customer' && /^\d{8}$/.test(buyer.code ?? '') ? buyer.code : null;

  const [billType, setBillType] = useState<NonNullable<BillType>>(
    companyCode ? 'company' : 'person',
  );

  const check = useCompanyCheck(companyCode ?? null);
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
      registerNumber: type === 'company' ? (check.company?.registerNumber ?? null) : null,
      companyName: type === 'company' ? (check.company?.name ?? null) : null,
      consumerNo: type === 'person' ? consumerNo : null,
    });

  return (
    <Dialog open={open} onOpenChange={setOpen}>
      <DialogTrigger asChild>
        <Button className="h-12 w-full rounded-lg text-base font-bold" size="lg" disabled={!ready}>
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
          check={check}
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
            disabled={billType === 'company' && !check.company}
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
