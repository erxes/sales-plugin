import { useQuery } from '@tanstack/react-query';
import { orpc } from '../orpc.ts';

type Action =
  | 'deal.view'
  | 'deal.manage'
  | 'deal.archive'
  | 'deal.remove'
  | 'board.manage'
  | 'pipeline.manage';

/** The signed-in member. The API decides; this only hides what it would refuse. */
export const useMe = () => {
  const { data } = useQuery({ ...orpc.me.queryOptions(), staleTime: 5 * 60_000 });

  return {
    userId: data?.userId,
    can: (action: Action) =>
      Boolean(data?.canChange && data.permissions.includes(`sales.${action}`)),
  };
};
