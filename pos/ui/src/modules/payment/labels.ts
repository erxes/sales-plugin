import type { Config } from '@/lib/types';

/** A payment type's name: cash and mobile by their own, the POS's by its title. */
export const paymentLabel = (config: Config, type: string) => {
  if (type === 'cash') return 'Бэлнээр';

  if (type === 'mobile') return 'Цахимаар';

  return config.pos.paymentTypes.find((one) => one.type === type)?.title || type;
};

/** The order's other payments, one per type with their sum. */
export const paidByType = (paidAmounts: { type: string; amount: number }[]) => {
  const byType = new Map<string, number>();

  for (const one of paidAmounts) byType.set(one.type, (byType.get(one.type) ?? 0) + one.amount);

  return [...byType].map(([type, amount]) => ({ type, amount }));
};
