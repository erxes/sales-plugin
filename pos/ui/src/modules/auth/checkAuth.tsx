import { useAtomValue } from 'jotai';
import { useQuery } from '@tanstack/react-query';
import { RefreshCwIcon, ServerOffIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { Button } from '@/components/ui/button';
import { orpc } from '@/lib/orpc';
import { configsAtom, configsStateAtom, currentUserAtom } from '@/store/config.store';
import { ConfigsFetch } from './configsFetch';
import { LoginPage } from './LoginPage';

/** Sets the hub up, signs the cashier in, then shows the till. */
export const CheckAuth = ({ children }: { children: ReactNode }) => {
  const configs = useAtomValue(configsAtom);
  const state = useAtomValue(configsStateAtom);
  const currentUser = useAtomValue(currentUserAtom);
  const retry = useQuery({ ...orpc.configs.list.queryOptions(), enabled: false });

  if (state === 'error')
    return (
      <div className="flex h-screen items-center justify-center bg-muted p-4">
        <div className="flex w-full max-w-sm flex-col items-center rounded-2xl bg-background p-8 text-center shadow-xl">
          <div className="flex size-12 items-center justify-center rounded-xl bg-destructive/10 text-destructive">
            <ServerOffIcon className="size-6" strokeWidth={1.5} />
          </div>
          <h1 className="mt-4 text-base font-semibold">Хабтай холбогдсонгүй</h1>
          <p className="mt-1 text-[13px] text-muted-foreground">
            Хаб ажиллаж байгаа эсэх, сүлжээгээ шалгаад дахин оролдоно уу
          </p>
          <Button
            className="mt-6 h-10 w-full font-semibold"
            loading={retry.isFetching}
            onClick={() => void retry.refetch()}
          >
            <RefreshCwIcon className="mr-2 size-4" />
            Дахин оролдох
          </Button>
        </div>
      </div>
    );

  if (!configs?.length) return <ConfigsFetch />;

  if (!currentUser) return <LoginPage />;

  return children;
};
