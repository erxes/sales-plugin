import type { OrderRow } from '@/lib/types';

export type SlotStatus = 'available' | 'serving' | 'reserved';

interface SlotStatusInfo {
  value: SlotStatus;
  label: string;
  dotClassName: string;
  badge: 'success' | 'warning' | 'info';
}

const AVAILABLE: SlotStatusInfo = {
  value: 'available',
  label: 'Сул',
  dotClassName: 'bg-success',
  badge: 'success',
};

export const SLOT_STATUSES: SlotStatusInfo[] = [
  AVAILABLE,
  { value: 'serving', label: 'Үйлчилж байна', dotClassName: 'bg-warning', badge: 'warning' },
  { value: 'reserved', label: 'Захиалгатай', dotClassName: 'bg-info', badge: 'info' },
];

export const slotStatusOf = (status: SlotStatus) =>
  SLOT_STATUSES.find((item) => item.value === status) ?? AVAILABLE;

export const statusOfOrders = (orders: OrderRow[]): SlotStatus => {
  if (!orders.length) return 'available';

  return orders.every((order) => order.isPre) ? 'reserved' : 'serving';
};
