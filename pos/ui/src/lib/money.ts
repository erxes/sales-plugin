/** How many decimals a currency's minor units have: 2 for MNT and USD, 0 for JPY. */
const digitsOf = (currency: string) =>
  new Intl.NumberFormat('en', { style: 'currency', currency }).resolvedOptions()
    .maximumFractionDigits ?? 2;

const symbols: Record<string, string> = { MNT: '₮' };

/** Minor units as major: 850000 MNT → 8500. */
export const toMajor = (amount: number, currency: string) => amount / 10 ** digitsOf(currency);

/** Major units as minor, rounded: 8500.5 MNT → 850050. */
export const toMinor = (amount: number, currency: string) =>
  Math.round(amount * 10 ** digitsOf(currency));

/** An amount as the till shows it: `8,500₮`. */
export const formatMoney = (amount: number, currency: string) =>
  `${toMajor(amount, currency).toLocaleString()}${symbols[currency] ?? ` ${currency}`}`;

/** A count with grouping, as the old client showed it: `1,250.5`. */
export const formatNum = (value: number) => value.toLocaleString();
