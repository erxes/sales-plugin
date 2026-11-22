import { useAtomValue } from 'jotai';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { userLabelAtom } from '@/store/config.store';
import { HeaderLogo } from './HeaderLogo';
import { HeaderMenu } from './HeaderMenu';

/** The header of the pages other than the till: menu, logo, cashier, and the page's own controls. */
export const HeaderLayout = ({
  children,
  hideUser,
}: {
  children?: ReactNode;
  hideUser?: boolean;
}) => {
  const label = useAtomValue(userLabelAtom);

  return (
    <header className="flex flex-none items-center justify-between border-b px-3 md:px-5 py-1.5 print:hidden h-14 ">
      <div className={cn('flex w-auto items-center', !hideUser && 'sm:w-1/3')}>
        <HeaderMenu />
        <HeaderLogo />
        {!hideUser && (
          <p className="hidden flex-auto text-center text-black/60 sm:block">{label}</p>
        )}
      </div>
      <div className={cn('pl-2 text-right sm:pl-4', !hideUser && 'sm:w-2/3')}>{children}</div>
    </header>
  );
};
