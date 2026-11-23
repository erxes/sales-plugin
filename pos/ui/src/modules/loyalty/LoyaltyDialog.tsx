import type { ReactNode } from 'react';
import { Dialog, DialogContent, DialogHeader, DialogTitle } from '@/components/ui/dialog';
import { CouponInput } from './CouponInput';
import { LoyaltyEarnPreview } from './LoyaltyEarnPreview';
import type { LoyaltySummary } from './useLoyaltySummary';
import { Wallets } from './Wallets';

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="space-y-1.5 border-t pt-3">
    <div className="text-xs font-medium text-neutral-500">{title}</div>
    {children}
  </div>
);

/** The whole of what the buyer holds, opened from the row under the buyer. */
export const LoyaltyDialog = ({
  open,
  onOpenChange,
  title,
  summary,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  summary: LoyaltySummary;
}) => {
  const { balances, frozen, earns, acceptCoupons, couponCode } = summary;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogHeader>
          <DialogTitle>{title}</DialogTitle>
        </DialogHeader>
        {(balances.length > 0 || earns) && (
          <Section title="Wallets">
            <Wallets balances={balances} frozen={frozen} />
            <LoyaltyEarnPreview className={balances.length ? undefined : 'border-t-0 pt-0'} />
          </Section>
        )}
        {(acceptCoupons || !!couponCode) && (
          <Section title="Coupon">
            <CouponInput />
          </Section>
        )}
      </DialogContent>
    </Dialog>
  );
};
