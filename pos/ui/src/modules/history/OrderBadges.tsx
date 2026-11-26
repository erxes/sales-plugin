import type { ReactNode } from 'react';
import { Badge } from '@/components/ui/badge';
import { ORDER_STATUS_LABELS, ORDER_TYPE_LABELS } from '@/lib/constants';
import { cn } from '@/lib/utils';
import type { OrderStatus, OrderType } from '@/lib/types';

/** erxes 3.0's badge tones, as the shared Badge's variants. */
const VARIANTS = {
  neutral: 'secondary',
  primary: 'default',
  warning: 'warning',
  info: 'info',
  success: 'success',
  destructive: 'destructive',
  outline: 'outline',
} as const;

type BadgeTone = keyof typeof VARIANTS;

const STATUS_TONES: Record<OrderStatus, BadgeTone> = {
  new: 'neutral',
  pending: 'warning',
  doing: 'warning',
  reDoing: 'warning',
  done: 'info',
  complete: 'success',
  return: 'destructive',
};

/** A small label in one of 3.0's tones. */
export const ToneBadge = ({
  tone,
  className,
  children,
}: {
  tone: BadgeTone;
  className?: string;
  children: ReactNode;
}) => (
  <Badge variant={VARIANTS[tone]} className={cn('h-6 rounded-sm py-0', className)}>
    {children}
  </Badge>
);

export const StatusBadge = ({ status }: { status: OrderStatus }) => (
  <ToneBadge tone={STATUS_TONES[status]}>{ORDER_STATUS_LABELS[status]}</ToneBadge>
);

export const TypeBadge = ({ type }: { type: OrderType }) => (
  <ToneBadge tone="primary">{ORDER_TYPE_LABELS[type]}</ToneBadge>
);
