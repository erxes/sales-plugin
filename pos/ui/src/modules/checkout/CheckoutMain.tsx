import { LoyaltySummary } from '@/modules/loyalty/LoyaltySummary';
import { PricingScheduleBanner } from '@/modules/loyalty/PricingScheduleBanner';
import { BuyAction } from './BuyAction';
import { BuyerPicker } from './BuyerPicker';
import { Cart } from './Cart';
import { ChooseType } from './ChooseType';
import { TotalAmount } from './TotalAmount';

/** The till's right side: the cart, its total, the order type and the buttons. */
export const CheckoutMain = () => (
  <div className="flex h-full flex-col">
    <BuyerPicker />
    <LoyaltySummary />
    <PricingScheduleBanner />
    <Cart />
    <div className="grid flex-none grid-cols-2 gap-2 pt-4 md:p-4">
      <TotalAmount />
      <ChooseType />
      <BuyAction />
    </div>
  </div>
);
