import { IconChevronRight, IconStar, IconTicket } from '@tabler/icons-react';
import { Badge, Button, Skeleton } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { useState } from 'react';
import { useCartPrices } from '@/hooks/useCartPrices';
import { formatNum } from '@/lib/money';
import { buyerAtom } from '@/store/order.store';
import { LoyaltyDialog } from './LoyaltyDialog';
import { useLoyaltySummary } from './useLoyaltySummary';

export const LoyaltySummary = () => {
  const buyer = useAtomValue(buyerAtom);
  const summary = useLoyaltySummary();
  const { couponError } = useCartPrices();
  const [open, setOpen] = useState(false);
  const { loading, visible, program, couponCode, checking, clearCoupon } = summary;

  if (loading) {
    return <Skeleton className="mt-2 h-8 w-full" />;
  }

  if (!visible) return null;

  return (
    <>
      <div className="mt-2 flex flex-wrap items-center gap-1.5 rounded-md border p-1.5">
        {program && (
          <Badge variant="muted">
            <IconStar />
            {formatNum(program.balance)}
            {program.tierName && ` · ${program.tierName}`}
          </Badge>
        )}
        {couponCode && (
          <Badge variant="info" onClose={checking ? undefined : clearCoupon}>
            <IconTicket />
            {couponCode}
          </Badge>
        )}
        {couponError && <Badge variant="destructive">{couponError}</Badge>}
        <Button
          size="sm"
          variant="ghost"
          tone="primary"
          className="ml-auto"
          onClick={() => setOpen(true)}
        >
          Loyalty
          <IconChevronRight />
        </Button>
      </div>
      <LoyaltyDialog
        open={open}
        onOpenChange={setOpen}
        title={buyer ? `${buyer.name} — урамшуулал` : 'Купон'}
        summary={summary}
      />
    </>
  );
};
