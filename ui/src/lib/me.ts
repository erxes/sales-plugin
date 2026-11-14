import { useQuery } from '@tanstack/react-query';
import { orpc } from '../orpc.ts';

type Action =
  | 'deal.view'
  | 'deal.manage'
  | 'deal.archive'
  | 'deal.remove'
  | 'board.manage'
  | 'pipeline.manage'
  | 'ebarimt.view'
  | 'ebarimt.manage';

/** The signed-in member. The API decides; this only hides what it would refuse. */
export const useMe = () => {
  const { data } = useQuery({ ...orpc.me.queryOptions(), staleTime: 5 * 60_000 });

  const has = (action: Action) => Boolean(data?.permissions.includes(`sales.${action}`));

  return {
    userId: data?.userId,
    /** May see what `action` covers, in a read-only organisation too. */
    sees: has,
    can: (action: Action) => Boolean(data?.canChange) && has(action),
  };
};
