import { useTranslation } from 'react-i18next';
import type { OrderStatus, OrderType, PosCover } from '../lib/types.ts';

export const ORDER_STATUSES = [
  'new',
  'doing',
  'reDoing',
  'done',
  'complete',
  'pending',
  'return',
] satisfies OrderStatus[];

export const ORDER_TYPES = [
  'take',
  'eat',
  'save',
  'delivery',
  'spend',
  'loss',
  'reject',
] satisfies OrderType[];

export const isOrderStatus = (value: string): value is OrderStatus =>
  ORDER_STATUSES.some((status) => status === value);

export const isOrderType = (value: string): value is OrderType =>
  ORDER_TYPES.some((type) => type === value);

export const useOrderStatusLabels = () => {
  const { t } = useTranslation('sales');

  return {
    new: t('status-new', 'New'),
    doing: t('status-doing', 'Doing'),
    reDoing: t('status-redoing', 'Redoing'),
    done: t('status-done', 'Done'),
    complete: t('status-complete', 'Complete'),
    pending: t('status-pending', 'Pending'),
    return: t('status-return', 'Returned'),
  } satisfies Record<OrderStatus, string>;
};

export const useOrderTypeLabels = () => {
  const { t } = useTranslation('sales');

  return {
    take: t('type-take', 'Take away'),
    eat: t('type-eat', 'Eat in'),
    save: t('type-save', 'Saved'),
    delivery: t('type-delivery', 'Delivery'),
    spend: t('type-spend', 'Spend'),
    loss: t('type-loss', 'Loss'),
    reject: t('type-reject', 'Reject'),
  } satisfies Record<OrderType, string>;
};

export const useCoverStatusLabels = () => {
  const { t } = useTranslation('sales');

  return {
    new: t('cover-new', 'New'),
    confirm: t('cover-confirmed', 'Confirmed'),
  } satisfies Record<PosCover['status'], string>;
};
