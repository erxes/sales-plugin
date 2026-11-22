import { useAtomValue } from 'jotai';
import { ChevronRightIcon, StarIcon, TicketIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { useCartPrices } from '@/hooks/useCartPrices';
import { formatNum } from '@/lib/money';
import { buyerAtom } from '@/store/order.store';
import { Chip } from './Chip';
import { LoyaltyDialog } from './LoyaltyDialog';
import { useLoyaltySummary } from './useLoyaltySummary';

/** One row under the buyer however much they hold; the rest is a dialog. */
export const LoyaltySummary = () => {
  const buyer = useAtomValue(buyerAtom);
  const summary = useLoyaltySummary();
  const { couponError } = useCartPrices();
  const [open, setOpen] = useState(false);
  const { loading, visible, frozen, wallet, couponCode, checking, clearCoupon } = summary;

  if (loading) {
    return (
      <div className="px-4 pb-3">
        <Skeleton className="h-8 w-full" />
      </div>
    );
  }

  if (!visible) return null;

  return (
    <div className="px-4 pb-3">
      <div className="flex flex-wrap items-center gap-1.5 rounded-md border p-1.5 text-xs">
        {frozen && <Chip tone="danger">Данс хаагдсан</Chip>}
        {wallet && (
          <Chip>
            <StarIcon className="h-3 w-3 shrink-0" />
            {formatNum(wallet.balance)}
            {wallet.tierName && ` · ${wallet.tierName}`}
          </Chip>
        )}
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
        summary={summary}
      />
    </div>
  );
};
