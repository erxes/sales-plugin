import { ActiveOrders } from '@/modules/orders/ActiveOrders';
import { HeaderLogo } from './HeaderLogo';
import { HeaderMenu } from './HeaderMenu';

/** The till's header: menu, logo and the open orders. */
export const Header = () => (
  <header className="flex flex-none items-center border-b px-4 py-1.5">
    <div className="flex w-auto flex-none items-center">
      <HeaderMenu />
      <div className="px-1" />
      <HeaderLogo />
    </div>
    <div className="flex flex-auto items-center overflow-hidden pl-4">
      <ActiveOrders />
    </div>
  </header>
);
