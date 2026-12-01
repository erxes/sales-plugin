import { Dialog } from 'erxes-ui';
import type { ReactNode } from 'react';
import { CouponInput } from './CouponInput';
import { LoyaltyEarnPreview } from './LoyaltyEarnPreview';
import type { LoyaltySummary } from './useLoyaltySummary';
import { Wallets } from './Wallets';

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <div className="flex flex-col gap-1.5 border-t pt-3">
    <div className="text-xs font-medium text-muted-foreground">{title}</div>
    {children}
  </div>
);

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
      <Dialog.Content className="max-w-md">
        <Dialog.Header>
          <Dialog.Title>{title}</Dialog.Title>
        </Dialog.Header>
        {(balances.length > 0 || earns) && (
          <Section title="Хэтэвч">
            <Wallets balances={balances} frozen={frozen} />
            <LoyaltyEarnPreview divided={balances.length > 0} />
          </Section>
        )}
        {(acceptCoupons || !!couponCode) && (
          <Section title="Купон ашиглах">
            <CouponInput />
          </Section>
        )}
      </Dialog.Content>
    </Dialog>
  );
};
