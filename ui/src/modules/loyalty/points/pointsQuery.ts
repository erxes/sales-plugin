import { useSearchParams } from 'react-router-dom';
import type { PointSource } from '@/loyalty/scores/labels.ts';
import { DEAL_TYPE } from '@/deals/record/dealRecord.ts';
import { POS_ORDER_TYPE } from '@/pos/record/posRecords.ts';

const KINDS = ['earned', 'spent', 'refunded', 'recalculated', 'other'] as const;

export type Kind = (typeof KINDS)[number];

export const INTERVALS = ['day', 'week', 'month'] as const;

export type Interval = (typeof INTERVALS)[number];

/** The record a source's entries are for, opened in core's side panel. */
export const recordTypeOf = (source: PointSource) =>
  source === 'deal' ? DEAL_TYPE : POS_ORDER_TYPE;

/** One sum the insights opened: a kind, a period of the timeline, or both, kept in the address. */
export const useDrill = () => {
  const [params, setParams] = useSearchParams();
  const kind = KINDS.find((value) => value === params.get('kind'));
  const interval = INTERVALS.find((value) => value === params.get('interval'));
  const key = params.get('period');

  return {
    kind,
    period: interval && key ? { interval, key } : undefined,
    clear: () =>
      setParams((current) => {
        const next = new URLSearchParams(current);

        ['kind', 'interval', 'period'].forEach((name) => next.delete(name));

        return next;
      }),
  };
};

/** The list's address opened to one kind or period. */
export const drillPath = (
  path: string,
  drill: { kind?: Kind; interval?: Interval; period?: string },
) => {
  const params = new URLSearchParams();

  if (drill.kind) params.set('kind', drill.kind);

  if (drill.interval && drill.period) {
    params.set('interval', drill.interval);
    params.set('period', drill.period);
  }

  return `${path}?${params.toString()}`;
};
