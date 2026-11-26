import { Badge } from '@/components/ui/badge';
import type { Cover } from '@/lib/types';

const STATUSES = {
  new: { label: 'Шинэ', variant: 'info' },
  reconf: { label: 'Дахин баталгаажуулах', variant: 'warning' },
  confirm: { label: 'Баталгаажсан', variant: 'success' },
} as const satisfies Record<Cover['status'], { label: string; variant: string }>;

/** Every status a cash-up can have. */
export const COVER_STATUSES = ['new', 'reconf', 'confirm'] as const satisfies Cover['status'][];

/** The statuses to filter the list by. */
export const COVER_STATUS_OPTIONS = COVER_STATUSES.map((value) => ({
  value,
  label: STATUSES[value].label,
}));

/** A cash-up's status: new, sent back by the office to correct, or confirmed. */
export const CoverStatusBadge = ({ status }: { status: Cover['status'] }) => (
  <Badge variant={STATUSES[status].variant} className="h-6 rounded-sm py-0">
    {STATUSES[status].label}
  </Badge>
);

/**
 * Whether erxes has a confirmed cash-up yet: the hub sends it once it is online, and shows why
 * erxes refused one. Nothing for one not confirmed.
 */
export const CoverSyncState = ({ cover }: { cover: Cover }) => {
  if (cover.status !== 'confirm') return null;

  if (cover.syncState === 'synced') return <span className="text-success">Илгээсэн</span>;

  if (cover.syncState === 'refused')
    return (
      <span className="truncate text-destructive" title={cover.syncError ?? undefined}>
        Татгалзсан: {cover.syncError}
      </span>
    );

  return <span className="text-muted-foreground">Илгээгээгүй</span>;
};
