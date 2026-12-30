import type { Deal } from '~/lib/types.ts';

const DAY = 24 * 60 * 60 * 1000;

/** Where the deal stands against its close date: past it, in its last day, or neither. */
export const closeStatusOf = (deal: Pick<Deal, 'closeDate' | 'isComplete'>, now: number) => {
  if (deal.isComplete) return 'complete';

  if (!deal.closeDate) return 'open';

  const left = new Date(deal.closeDate).getTime() - now;

  if (left < 0) return 'overdue';

  return left < DAY ? 'soon' : 'open';
};
