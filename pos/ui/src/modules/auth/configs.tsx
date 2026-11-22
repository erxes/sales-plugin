import { useAtomValue } from 'jotai';
import { type ReactNode, useEffect } from 'react';
import { Loader } from '@/components/ui/loader';
import { hexToHsl } from '@/lib/utils';
import { configAtom, configLoadingAtom } from '@/store/config.store';
import { z } from 'zod';

const Colors = z.object({ colors: z.object({ primary: z.string().optional() }).optional() });

/** Loads the device's POS and its cashier, and paints the POS's primary colour. */
export const Configs = ({ children }: { children: ReactNode }) => {
  const loading = useAtomValue(configLoadingAtom);
  const config = useAtomValue(configAtom);

  useEffect(() => {
    if (config) document.title = config.pos.name;
  }, [config]);

  if (loading) return <Loader className="h-screen" />;

  const primary = Colors.safeParse(config?.pos.uiOptions).data?.colors?.primary;

  return (
    <>
      {primary && <style>{`:root { --primary: ${hexToHsl(primary)}; }`}</style>}
      {children}
    </>
  );
};
