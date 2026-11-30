import { z } from 'zod';
import { useConfig } from '@/hooks/useConfig';
import type { Slot } from '@/lib/types';
import { useUnpaidOrders } from '@/modules/orders/ActiveOrders';
import { statusOfOrders } from './slotStatuses';

const DECOR_KEY = 'isShape';

const SlotOption = z
  .object({
    width: z.number().optional(),
    height: z.number().optional(),
    top: z.number().optional(),
    left: z.number().optional(),
    rotateAngle: z.number().optional(),
    borderRadius: z.number().optional(),
    zIndex: z.coerce.number().optional(),
    [DECOR_KEY]: z.boolean().optional(),
  })
  .transform(({ [DECOR_KEY]: decor, ...place }) => ({ ...place, decor: decor ?? false }));

export type SlotOption = z.infer<typeof SlotOption>;

const optionOf = (slot: Slot): SlotOption => {
  const parsed = SlotOption.safeParse(slot.option);

  return parsed.success ? parsed.data : { decor: false };
};

export const useTables = () => {
  const { config } = useConfig();
  const { data, isLoading } = useUnpaidOrders();
  const orders = data?.orders ?? [];

  const slots = config.slots.map((table) => {
    const own = orders.filter((order) => order.slotCode === table.code);

    return { table, option: optionOf(table), orders: own, status: statusOfOrders(own) };
  });

  return { slots, loading: isLoading };
};
