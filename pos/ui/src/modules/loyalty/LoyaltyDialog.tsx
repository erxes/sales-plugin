import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { useConfig } from '@/hooks/useConfig';
import { CouponInput } from './CouponInput';
import { useCoupon } from './useCoupon';

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="space-y-1.5 border-t pt-3">
    <div className="text-xs font-medium text-neutral-500">{title}</div>
    {children}
  </div>
);

/** The whole of what the order's loyalty holds, opened from the row under the buyer. */
export const LoyaltyDialog = ({
  open,
  onOpenChange,
  title,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
}) => {
  const { config } = useConfig();
  const { couponCode } = useCoupon();

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {(config.pos.acceptCoupons || !!couponCode) && (
          <Section title="Coupon">
            <CouponInput />
          </Section>
        )}
      </DialogContent>
    </Dialog>
  );
};
