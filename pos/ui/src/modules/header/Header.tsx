import { ActiveOrders } from '@/modules/orders/ActiveOrders';
import { HeaderLogo } from './HeaderLogo';
import { HeaderMenu } from './HeaderMenu';
import { SyncPill } from './SyncPill';
import { TillUser } from './TillUser';

/**
 * The till's header: menu and logo, the open orders in the middle, and on the right whether the
 * hub's orders reached erxes and who sells at this till.
 */
export const Header = () => (
  <header className="flex h-16 flex-none items-center gap-2 border-b bg-background px-3 md:px-4">
    <div className="flex flex-none items-center gap-1">
      <HeaderMenu />
      <HeaderLogo />
    </div>
    <div className="mx-1 hidden h-8 w-px flex-none bg-border sm:block" aria-hidden />
    <div className="flex min-w-0 flex-auto items-center">
      <ActiveOrders />
    </div>
    <div className="flex flex-none items-center gap-3">
      <SyncPill />
      <TillUser />
    </div>
  </header>
);
