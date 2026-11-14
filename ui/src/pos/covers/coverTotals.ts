import type { PosCover } from '../../lib/types.ts';

type Detail = PosCover['details'][number];

/** What one payment kind of a cash-up counted. */
export const detailTotal = (detail: Detail) =>
  detail.paidSummary.reduce((sum, row) => sum + row.amount, 0);

/** What the whole cash-up counted. */
export const coverTotal = (cover: Pick<PosCover, 'details'>) =>
  cover.details.reduce((sum, detail) => sum + detailTotal(detail), 0);
