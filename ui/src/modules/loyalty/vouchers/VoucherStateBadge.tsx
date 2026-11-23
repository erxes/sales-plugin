import { Badge, type BadgeProps } from 'erxes-ui';
import { useVoucherLabels, type Voucher } from './labels.ts';

const VARIANTS = {
  new: 'success',
  held: 'info',
  used: 'secondary',
  cancelled: 'destructive',
  expired: 'muted',
} as const satisfies Record<Voucher['state'], BadgeProps['variant']>;

/** A voucher's state: unused reads green, on an open sale blue, cancelled red, expired muted. */
export const VoucherStateBadge = ({ state }: { state: Voucher['state'] }) => {
  const labels = useVoucherLabels();

  return <Badge variant={VARIANTS[state]}>{labels.state[state]}</Badge>;
};
