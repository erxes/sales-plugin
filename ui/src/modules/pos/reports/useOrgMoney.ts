import { useFormat } from 'erxes-ui';
import { useMoney } from '~/lib/format.ts';
import { useOrgCurrency } from '~/lib/people.ts';

/** Formats a report's sum in the organisation's currency, a plain number until it loads. */
export const useOrgMoney = () => {
  const format = useFormat();
  const money = useMoney();
  const currency = useOrgCurrency();

  return (amount: number) => (currency ? money(amount, currency) : format.number(amount));
};
