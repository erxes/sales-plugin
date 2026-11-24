import type { Bank, Config } from '@/lib/types';

/** The banks whose card terminals the till knows, by their payment type's code. */
export const BANKS = ['khaanCard', 'golomtCard', 'TDBCard', 'capitron'] as const satisfies Bank[];

const BANK_LABELS: Record<Bank, string> = {
  khaanCard: 'Хаан банк',
  golomtCard: 'Голомт банк',
  TDBCard: 'ХXБанк',
  capitron: 'Капитрон банк',
};

export const isBank = (type: string): type is Bank => BANKS.some((bank) => bank === type);

/** A payment type's name: cash, mobile and the banks by their own, the POS's by its title. */
export const paymentLabel = (config: Config, type: string) => {
  if (type === 'cash') return 'Бэлнээр';

  if (type === 'mobile') return 'Цахимаар';

  if (isBank(type)) return BANK_LABELS[type];

  return config.pos.paymentTypes.find((one) => one.type === type)?.title || type;
};

/** The order's other payments, one per type with their sum. */
export const paidByType = (paidAmounts: { type: string; amount: number }[]) => {
  const byType = new Map<string, number>();

  for (const one of paidAmounts) byType.set(one.type, (byType.get(one.type) ?? 0) + one.amount);

  return [...byType].map(([type, amount]) => ({ type, amount }));
};
