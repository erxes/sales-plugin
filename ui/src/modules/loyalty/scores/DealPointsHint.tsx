import { IconCoins } from '@tabler/icons-react';
import { useTranslation } from 'react-i18next';
import type { DealDetail } from '~/lib/types.ts';
import { useDealPipeline } from '@/deals/record/dealRecord.ts';
import { usePoints } from '@/loyalty/labels.ts';
import { pointsTotals, useDealLoyalty } from './dealLoyalty.ts';

/**
 * Beside the deal's totals, in a line: the points it earned, or else what it earns at the next
 * stage that earns. The Loyalty tab has the rest.
 */
export const DealPointsHint = ({ deal }: { deal: DealDetail }) => {
  const { t } = useTranslation('sales');
  const points = usePoints();
  const loyalty = useDealLoyalty(deal);
  const stages = useDealPipeline(deal).data?.stages ?? [];

  if (!loyalty.data) return null;

  const { earned } = pointsTotals(loyalty.data.standing);

  const ahead = loyalty.data.earns.filter(
    (row) => (row.points ?? 0) > 0 && !row.stageIds.includes(deal.stageId),
  );

  const total = ahead.reduce((sum, row) => sum + (row.points ?? 0), 0);
  const stage = stages.find((candidate) => ahead[0]?.stageIds.includes(candidate.id));

  const text =
    earned > 0
      ? t('deal-earned-points', '{{points}} points earned', { points: points(earned) })
      : total > 0
        ? t('deal-earns-points', '+{{points}} points at {{stage}}', {
            points: points(total),
            stage: stage?.name ?? '',
          })
        : null;

  if (!text) return null;

  return (
    <span className="inline-flex items-center gap-1 px-2 text-xs text-muted-foreground">
      <IconCoins className="size-3.5" />
      {text}
    </span>
  );
};
