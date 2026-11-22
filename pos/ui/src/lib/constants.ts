import type { ItemStatus, OrderStatus, OrderType } from './types';

export const ORDER_TYPE_LABELS: Record<OrderType, string> = {
  eat: 'Зааланд',
  take: 'Авч явах',
  save: 'Хадгалах',
  delivery: 'Хүргэлтээр',
  loss: 'Хорогдол',
  spend: 'Зарлагадсан',
  reject: 'Гологдол',
};

/** Order types that sell; the rest take stock out with nothing paid. */
export const SALE_TYPES: OrderType[] = ['eat', 'take', 'save', 'delivery'];

export const OUT_TYPES: OrderType[] = ['spend', 'loss', 'reject'];

export const ORDER_STATUS_LABELS: Record<OrderStatus, string> = {
  new: 'Шинэ',
  doing: 'Хийгдэж буй',
  reDoing: 'Дахин хийгдэж буй',
  done: 'Бэлэн',
  complete: 'Дууссан',
  pending: 'Хүлээгдэж буй',
  return: 'Буцаагдсан',
};

export const ITEM_STATUS_LABELS: Record<ItemStatus, string> = {
  new: 'Шинэ',
  confirm: 'Хийгдэж буй',
  done: 'Бэлэн',
};

/** Orders still open in the kitchen or at the till. */
export const ACTIVE_STATUSES: OrderStatus[] = ['new', 'doing', 'reDoing', 'pending'];

/** The till's layouts, picked per device in the settings. */
export const MODES = ['main', 'coffee-shop', 'restaurant'] as const;

export type Mode = (typeof MODES)[number];

export const MODE_LABELS: Record<Mode, string> = {
  main: 'Үндсэн',
  'coffee-shop': 'Кофе шоп',
  restaurant: 'Ресторан',
};
