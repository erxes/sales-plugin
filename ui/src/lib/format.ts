const formats = new Map<string, Intl.NumberFormat>();

const formatOf = (currency: string) => {
  const known = formats.get(currency);

  if (known) return known;

  const format = new Intl.NumberFormat(undefined, { style: 'currency', currency });

  formats.set(currency, format);

  return format;
};

/** Decimals of a currency: amounts are integers in its smallest unit. */
const digitsOf = (currency: string) =>
  formatOf(currency).resolvedOptions().maximumFractionDigits ?? 2;

/** 1250 USD → "$12.50". */
export const formatMoney = (amount: number, currency: string) =>
  formatOf(currency).format(amount / 10 ** digitsOf(currency));

/** The amount a person typed ("12.5") in the currency's smallest unit (1250). */
export const toMinor = (typed: number, currency: string) =>
  Math.round(typed * 10 ** digitsOf(currency));

/** The smallest unit (1250) as a person reads it (12.5). */
export const toMajor = (amount: number, currency: string) => amount / 10 ** digitsOf(currency);

export const formatDate = (value: Date | string | null | undefined) =>
  value ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium' }).format(new Date(value)) : '';

export const formatDateTime = (value: Date | string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(
        new Date(value),
      )
    : '';

/** A plain number as the reader's locale writes it: 12500 → "12,500". */
export const formatNumber = (value: number) => new Intl.NumberFormat().format(value);
