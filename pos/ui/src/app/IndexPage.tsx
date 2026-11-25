import { useAtomValue } from 'jotai';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { CheckoutMain } from '@/modules/checkout/CheckoutMain';
import { Header } from '@/modules/header/Header';
import { CartAuditSync } from '@/modules/logs/CartAuditSync';
import { CheckoutDialog } from '@/modules/payment/CheckoutDialog';
import { BarcodeListener } from '@/modules/products/BarcodeListener';
import { ProductsContainer } from '@/modules/products/ProductsContainer';
import { SelectTab, Slots } from '@/modules/slots/Slots';
import { modeAtom, selectedTabAtom } from '@/store/ui.store';

/** The till: the menu on the left, the cart on the right, and the payment dialog over both. */
export const IndexPage = () => {
  const mode = useAtomValue(modeAtom);
  const tab = useAtomValue(selectedTabAtom);

  useLiveOrders();

  return (
    <BarcodeListener>
      <Header />
      <section className="flex overflow-hidden flex-auto items-stretch">
        <div className="relative flex h-full min-w-0 flex-auto flex-col bg-surface p-4 pr-1">
          {mode === 'restaurant' ? (
            <>
              <Slots />
              {tab === 'products' && <ProductsContainer />}
              <SelectTab />
            </>
          ) : (
            <ProductsContainer />
          )}
        </div>
        <div className="flex w-[34%] min-w-[340px] max-w-[460px] flex-none flex-col border-l bg-background">
          <CheckoutMain />
        </div>
      </section>
      <CheckoutDialog />
      <CartAuditSync />
    </BarcodeListener>
  );
};
