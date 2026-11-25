import { useAtomValue } from 'jotai';
import { useLocation, useNavigate } from 'react-router';
import { Image } from '@/components/ui/image';
import { useOpenOrder } from '@/modules/orders/ActiveOrders';
import { configAtom } from '@/store/config.store';

/**
 * The POS's logo; on the till it starts a new order, as the header's New order button does,
 * elsewhere it goes back to the till.
 */
export const HeaderLogo = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const { choose, dialog } = useOpenOrder();
  const config = useAtomValue(configAtom);
  const logo = config?.pos.uiOptions.logo;

  return (
    <div className="block">
      <button
        type="button"
        aria-label={pathname === '/' ? 'Шинэ захиалга' : 'Касс руу буцах'}
        className="flex h-10 items-center rounded-md px-2 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        onClick={() => (pathname === '/' ? choose(null) : void navigate('/'))}
      >
        <Image
          alt="logo"
          src={logo || '/logo-dark.png'}
          fallBack="/logo-dark.png"
          height={24}
          width={48}
          className="object-contain h-8 w-auto min-w-[5rem]"
        />
      </button>
      {dialog}
    </div>
  );
};
