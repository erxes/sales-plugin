import { useFormat } from 'erxes-ui';

/** ISO 4217 currencies with no minor unit. */
const ZERO_DECIMALS = new Set([
  'BIF',
  'CLP',
  'DJF',
  'GNF',
  'ISK',
  'JPY',
  'KMF',
  'KRW',
  'PYG',
  'RWF',
  'UGX',
  'VND',
  'VUV',
  'XAF',
  'XOF',
  'XPF',
]);

/** ISO 4217 currencies with a thousandth as their minor unit. */
const THREE_DECIMALS = new Set(['BHD', 'IQD', 'JOD', 'KWD', 'LYD', 'OMR', 'TND']);

/** Decimals of a currency: amounts are integers in its smallest unit. */
const digitsOf = (currency: string) => {
  const code = currency.toUpperCase();

  if (ZERO_DECIMALS.has(code)) return 0;

  return THREE_DECIMALS.has(code) ? 3 : 2;
};

/** The amount a person typed ("12.5") in the currency's smallest unit (1250). */
export const toMinor = (typed: number, currency: string) =>
  Math.round(typed * 10 ** digitsOf(currency));

/** The smallest unit (1250) as a person reads it (12.5). */
export const toMajor = (amount: number, currency: string) => amount / 10 ** digitsOf(currency);

/** Formats an amount in the currency's smallest unit: 1250 USD → "USD 12.50". */
export const useMoney = () => {
  const format = useFormat();

  return (amount: number, currency: string) => format.currency(toMajor(amount, currency), currency);
};

type DateValue = Date | string | null | undefined;

/** Dates in the UI's language; a missing date reads as ''. */
export const useDates = () => {
  const format = useFormat();

  return {
    date: (value: DateValue) => (value ? format.date(value) : ''),
    dateTime: (value: DateValue) => (value ? format.dateTime(value) : ''),
  };
};
