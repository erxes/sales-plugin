import { useAtomValue } from 'jotai';
import { ServerOffIcon } from 'lucide-react';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { configsAtom, configsStateAtom, currentUserAtom } from '@/store/config.store';
import { ConfigsFetch } from './configsFetch';
import { LoginPage } from './LoginPage';

/** Sets the hub up, signs the cashier in, then shows the till. */
export const CheckAuth = ({ children }: { children: ReactNode }) => {
  const configs = useAtomValue(configsAtom);
  const state = useAtomValue(configsStateAtom);
  const currentUser = useAtomValue(currentUserAtom);

  if (state === 'error')
    return (
      <div className="flex h-screen flex-col items-center justify-center">
        <ServerOffIcon className={cn('m-4 h-12 w-12')} strokeWidth={0.8} />
        <h5>Хабтай холбогдсонгүй</h5>
        <br />
        <p>Сервертэй холбогдоход алдаа гарлаа</p>
      </div>
    );

  if (!configs?.length) return <ConfigsFetch />;

  if (!currentUser) return <LoginPage />;

  return children;
};
