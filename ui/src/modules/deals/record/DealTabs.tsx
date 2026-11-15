import { Spinner, type TRecordSlotProps } from 'erxes-ui';
import type { ReactNode } from 'react';
import { ErrorState } from '~/components/States.tsx';
import { useMe } from '~/lib/me.ts';
import type { DealDetail } from '~/lib/types.ts';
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

  return (
    <div className="flex flex-col gap-4 p-3">{children(deal.data, !me.can('deal.manage'))}</div>
  );
};

/** Products: the deal's lines and totals, then the slips its stage prints. */
export const DealProductsTab = ({ contentId }: TRecordSlotProps) => (
  <WithDeal contentId={contentId}>
    {(deal, disabled) => (
      <>
        <DealLines deal={deal} disabled={disabled} />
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
