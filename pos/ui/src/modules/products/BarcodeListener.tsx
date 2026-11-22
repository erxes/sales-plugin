import { useSetAtom } from 'jotai';
import { type ReactNode, useEffect } from 'react';
import { toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { addToCartAtom } from '@/store/cart.store';
import { menuOf } from './catalog';

/** A scanner types faster than this between keys. */
const SCAN_GAP = 50;

/** Adds the product a barcode scanner reads, unless the cashier is typing in a field. */
export const BarcodeListener = ({ children }: { children: ReactNode }) => {
  const { config } = useConfig();
  const addToCart = useSetAtom(addToCartAtom);

  useEffect(() => {
    let code = '';
    let last = 0;

    const onKey = (event: KeyboardEvent) => {
      if (event.target instanceof HTMLInputElement || event.target instanceof HTMLTextAreaElement)
        return;

      const now = Date.now();

      if (now - last > SCAN_GAP) code = '';

      last = now;

      if (event.key === 'Enter' && code.length > 3) {
        const product = menuOf(config).find((one) => one.barcode === code);

        if (product) addToCart(product);
        else toast({ variant: 'destructive', description: `${code} баркодтой бараа олдсонгүй` });

        code = '';

        return;
      }

      if (event.key.length === 1) code += event.key;
    };

    window.addEventListener('keydown', onKey);

    return () => window.removeEventListener('keydown', onKey);
  }, [config, addToCart]);

  return children;
};
