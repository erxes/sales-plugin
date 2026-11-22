import { useAtomValue } from 'jotai';
import { AnimatePresence } from 'motion/react';
import { ScrollArea } from '@/components/ui/scroll-area';
import { cartAtom } from '@/store/cart.store';
import { CartItem } from './CartItem';

export const Cart = () => {
  const cart = useAtomValue(cartAtom);

  if (!cart.length) {
    return (
      <div className="flex items-center justify-center h-full">
        <p className="text-muted-foreground">Сагс хоосон байна</p>
      </div>
    );
  }

  return (
    <ScrollArea className="flex flex-auto flex-col border-t">
      <AnimatePresence>
        {cart.map((item, index) => (
          <CartItem key={item.key} item={item} first={index === 0} />
        ))}
      </AnimatePresence>
    </ScrollArea>
  );
};
