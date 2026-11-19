import { Spinner, type TRecordSlotProps } from 'erxes-ui';
import type { ReactNode } from 'react';
import { ErrorState } from '~/components/States.tsx';
import { useMe } from '~/lib/me.ts';
import type { DealDetail } from '~/lib/types.ts';
import { DealCoupon } from '@/loyalty/coupons/DealCoupon.tsx';
import { DealPayments } from '@/loyalty/scores/DealPayments.tsx';
import { OrderRows } from '@/pos/record/OrderRows.tsx';
import { Checklists } from './Checklists.tsx';
import { DealLines } from './DealLines.tsx';
import { DealReceipts } from './DealReceipts.tsx';
import { useDeal } from './dealRecord.ts';
import { DealSlips } from './Slips.tsx';

/** A tab's body once the deal has loaded. */
const WithDeal = ({
  contentId,
  children,
}: {
  contentId: string;
  children: (deal: DealDetail, disabled: boolean) => ReactNode;
}) => {
  const me = useMe();
  const deal = useDeal(contentId);

  if (deal.error) return <ErrorState error={deal.error} retry={() => void deal.refetch()} />;

  if (!deal.data) return <Spinner area="lg" />;

  // Sections run edge to edge with their own padding, as a customer's tabs do; a block (not a
  // flex column) keeps the wide lines table from widening the tab past the panel.
  return <div>{children(deal.data, !me.can('deal.manage'))}</div>;
};

/** Products: the deal's lines and totals, then the slips its stage prints. */
export const DealProductsTab = ({ contentId }: TRecordSlotProps) => (
  <WithDeal contentId={contentId}>
    {(deal, disabled) => (
      <>
        <DealLines deal={deal} disabled={disabled} />
        <DealCoupon deal={deal} disabled={disabled} />
        <DealPayments deal={deal} disabled={disabled} />
        <DealSlips deal={deal} />
      </>
    )}
  </WithDeal>
);

export const DealChecklistsTab = ({ contentId }: TRecordSlotProps) => (
  <WithDeal contentId={contentId}>
    {(deal, disabled) => <Checklists dealId={deal.id} disabled={disabled} />}
  </WithDeal>
);

/** eBarimt: the tax receipts issued for the deal. */
export const DealReceiptsTab = ({ contentId }: TRecordSlotProps) => (
  <div className="p-3">
    <DealReceipts dealId={contentId} />
  </div>
);

/** POS orders made into this deal, each opening on top. */
export const DealOrdersTab = ({ contentId }: TRecordSlotProps) => (
  <div className="p-1">
    <OrderRows input={{ dealId: contentId }} />
  </div>
);
