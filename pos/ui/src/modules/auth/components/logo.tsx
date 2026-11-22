import { useAtomValue } from 'jotai';
import { Image } from '@/components/ui/image';
import { configAtom } from '@/store/config.store';

export const Logo = () => {
  const config = useAtomValue(configAtom);
  const logo = config?.pos.uiOptions.logo;

  return (
    <Image
      alt="name"
      src={logo || '/logo-dark.png'}
      fallBack="/logo-dark.png"
      height={48}
      width={96}
      className="object-contain h-12 w-auto min-w-24"
    />
  );
};
