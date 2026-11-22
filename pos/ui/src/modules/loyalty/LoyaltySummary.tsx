import { useAtomValue } from 'jotai';
import { ChevronRightIcon, TicketIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { useCartPrices } from '@/hooks/useCartPrices';
import { useConfig } from '@/hooks/useConfig';
import { buyerAtom } from '@/store/order.store';
import { Chip } from './Chip';
import { LoyaltyDialog } from './LoyaltyDialog';
import { useCoupon } from './useCoupon';

/** One row under the buyer however much the order's loyalty holds; the rest is a dialog. */
export const LoyaltySummary = () => {
  const { config } = useConfig();
  const buyer = useAtomValue(buyerAtom);
  const { couponCode, checking, clearCoupon } = useCoupon();
  const { couponError } = useCartPrices();
  const [open, setOpen] = useState(false);

  // A coupon needs no customer, so the row stays for it alone.
  if (!config.pos.acceptCoupons && !couponCode) return null;

  return (
    <div className="px-4 pb-3">
      <div className="flex flex-wrap items-center gap-1.5 rounded-md border p-1.5 text-xs">
        {couponCode && (
          <Chip tone="accent" disabled={checking} onRemove={clearCoupon}>
            <TicketIcon className="h-3 w-3 shrink-0" />
            {couponCode}
          </Chip>
        )}
        {couponError && <Chip tone="danger">{couponError}</Chip>}
        <Button
          size="sm"
          variant="ghost"
          className="ml-auto h-6 px-1.5 text-xs font-medium text-indigo-700"
          onClick={() => setOpen(true)}
        >
          Loyalty
          <ChevronRightIcon className="h-3 w-3" />
        </Button>
      </div>
      <LoyaltyDialog
        open={open}
        onOpenChange={setOpen}
        title={buyer ? `${buyer.name} — loyalty` : 'Coupon'}
      />
    </div>
  );
};
