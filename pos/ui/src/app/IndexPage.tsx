import { cn } from 'erxes-ui';
import { useAtomValue } from 'jotai';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { Header } from '@/modules/header/Header';
import { CartAuditSync } from '@/modules/logs/CartAuditSync';
import { CheckoutDialog } from '@/modules/payment/CheckoutDialog';
import { BarcodeListener } from '@/modules/products/BarcodeListener';
import { ProductsContainer } from '@/modules/products/ProductsContainer';
import { FloorPlan } from '@/modules/slots/FloorPlan';
import { SelectTab } from '@/modules/slots/SelectTab';
import { modeAtom, selectedTabAtom } from '@/store/ui.store';
import { SalesWorkspace } from './SalesWorkspace';

const Restaurant = () => {
  const selectedTab = useAtomValue(selectedTabAtom);

  return (
    <div
      className={cn(
        'relative flex min-h-0 flex-1 flex-col',
        selectedTab === 'products' ? 'pb-16' : 'p-3',
      )}
    >
      <FloorPlan />
      {selectedTab === 'products' && <ProductsContainer />}
      <SelectTab />
    </div>
  );
};

export const IndexPage = () => {
  const mode = useAtomValue(modeAtom);

  useLiveOrders();

  return (
    <BarcodeListener>
      <Header />
      <SalesWorkspace>
        {mode === 'restaurant' ? <Restaurant /> : <ProductsContainer />}
      </SalesWorkspace>
      <CheckoutDialog />
      <CartAuditSync />
    </BarcodeListener>
  );
};
