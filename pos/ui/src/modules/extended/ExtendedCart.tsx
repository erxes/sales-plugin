import { useAtomValue } from 'jotai';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { cartAtom } from '@/store/cart.store';

const formatIndex = (index: number) => String(index + 1).padStart(2, '0');

/** The till's cart as the customer reads it: each line's count, price and amount. */
export const ExtendedCart = () => {
  const cart = useAtomValue(cartAtom);
  const { currency } = useConfig();

  return (
    <>
      <div className="mb-1 flex rounded-sm border-transparent bg-primary p-3 text-center text-xs font-semibold leading-4 text-white">
        <div className="flex w-6/12 text-left">
          <span className="w-1/6 pl-2">#</span>
          <span className="w-5/6">Барааны нэр</span>
        </div>
        <span className="w-2/12">Тоо ширхэг</span>
        <span className="w-2/12">Үнэ</span>
        <span className="w-2/12">Нийт үнэ</span>
      </div>
      {cart.map((item, index) => (
        <div
          key={item.key}
          className="mb-1 flex h-8 items-center rounded-sm bg-gray-100 px-3 text-center text-xs font-semibold"
        >
          <div className="flex w-6/12 text-left">
            <span className="w-1/6">{formatIndex(index)}</span>
            <span className="w-5/6">{item.name}</span>
          </div>
          <span className="w-2/12">{item.quantity}</span>
          <span className="w-2/12">{formatMoney(item.unitPrice, currency)}</span>
          <span className="w-2/12">
            {formatMoney(Math.round(item.unitPrice * item.quantity), currency)}
          </span>
        </div>
      ))}
    </>
  );
};
