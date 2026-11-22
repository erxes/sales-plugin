import { useAtom, useSetAtom } from 'jotai';
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select';
import { useConfig } from '@/hooks/useConfig';
import { ORDER_TYPE_LABELS } from '@/lib/constants';
import type { OrderType } from '@/lib/types';
import { cartChangedAtom } from '@/store/cart.store';
import { orderTypeAtom } from '@/store/order.store';

const isType = (value: string, types: OrderType[]): value is OrderType =>
  types.some((type) => type === value);

/** Eat in, take away, delivery or a stock-out type, as the POS allows. */
export const ChooseType = () => {
  const { config } = useConfig();
  const [type, setType] = useAtom(orderTypeAtom);
  const setChanged = useSetAtom(cartChangedAtom);

  const types = config.pos.allowTypes.length
    ? config.pos.allowTypes
    : (['eat', 'take'] satisfies OrderType[]);

  return (
    <Select
      value={type}
      onValueChange={(value) => {
        if (isType(value, types)) {
          setType(value);
          setChanged(true);
        }
      }}
    >
      <SelectTrigger
        className="h-11 bg-black text-center text-sm font-bold text-white"
        aria-label="Захиалгын төрөл"
      >
        <SelectValue />
      </SelectTrigger>
      <SelectContent>
        <SelectGroup>
          {types.map((one) => (
            <SelectItem value={one} key={one}>
              {ORDER_TYPE_LABELS[one]}
            </SelectItem>
          ))}
        </SelectGroup>
      </SelectContent>
    </Select>
  );
};
