import { useAtomValue } from 'jotai';
import { z } from 'zod';
import { Image } from '@/components/ui/image';
import { configAtom } from '@/store/config.store';

const Logo$ = z.object({ logo: z.string().optional() });

export const Logo = () => {
  const config = useAtomValue(configAtom);
  const { logo } = Logo$.safeParse(config?.pos.uiOptions).data ?? {};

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
