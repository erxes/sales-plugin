import { z } from 'zod';
import { useConfig } from '@/hooks/useConfig';
import type { Order } from '@/lib/types';

const DeliveryNote = z.object({ description: z.string() });

export const noteOf = (order: Order) => {
  const delivery = DeliveryNote.safeParse(order.deliveryInfo);

  return order.description || (delivery.success ? delivery.data.description : '');
};

export const linesToMake = (order: Order) => order.items.filter((item) => !item.isPackage);

export const useSlotName = (code: string | null) => {
  const { config } = useConfig();

  return config.slots.find((slot) => slot.code === code)?.name ?? code;
};
