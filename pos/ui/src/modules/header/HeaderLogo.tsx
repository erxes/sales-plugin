import { useAtomValue, useSetAtom } from 'jotai';
import { useLocation, useNavigate } from 'react-router';
import { z } from 'zod';
import { Image } from '@/components/ui/image';
import { configAtom } from '@/store/config.store';
import { setInitialAtom } from '@/store/order.store';

const UiOptions = z.object({ logo: z.string().optional() });

/** The POS's logo; on the till it starts a new order, elsewhere it goes back to the till. */
export const HeaderLogo = () => {
  const { pathname } = useLocation();
  const navigate = useNavigate();
  const setInitial = useSetAtom(setInitialAtom);
  const config = useAtomValue(configAtom);
  const { logo } = UiOptions.safeParse(config?.pos.uiOptions).data ?? {};

  return (
    <div className="rounded-md bg-gray-100 p-1 mx-1 block">
      <button
        type="button"
        className="rounded-sm bg-white px-3 text-black"
        onClick={() =>
          pathname === '/' ? setInitial(config?.pos.allowTypes[0]) : void navigate('/')
        }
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
    </div>
  );
};
