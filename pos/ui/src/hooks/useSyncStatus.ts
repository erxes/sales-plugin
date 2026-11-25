import { useQuery } from '@tanstack/react-query';
import { orpc } from '@/lib/orpc';

/** The hub's sync state, asked every 10 s: what waits to reach erxes, and whether erxes answers. */
export const useSyncStatus = () =>
  useQuery({ ...orpc.sync.status.queryOptions(), refetchInterval: 10_000 });

/** Whether erxes answers the hub now, so the till offers what needs it; yes until the hub says. */
export const useOnline = () => useSyncStatus().data?.online ?? true;

/** Why something that needs erxes is off while it doesn't answer. */
export const OFFLINE_HINT = 'erxes-тэй холбогдоогүй';
