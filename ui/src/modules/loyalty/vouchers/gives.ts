import { useFormat, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useOrgCurrency, useProducts } from '~/lib/people.ts';
import { useNow } from '~/lib/useNow.ts';
import { OPEN_STATES, type Voucher, type VoucherCampaign } from './labels.ts';

// What a voucher gives and until when, in the words every voucher screen shows: the list, its
// panel, an owner's Loyalty tab, a deal's picker and the campaigns' settings.

const DAY = 24 * 60 * 60 * 1000;

/** An open voucher ending within this many days stands out. */
const SOON_DAYS = 7;

/** What a voucher gives, kept from its campaign, or what each voucher of a campaign gives. */
type Terms = Pick<
  VoucherCampaign,
  'voucherType' | 'kind' | 'value' | 'bonusCount' | 'bonusProductId'
>;

/**
 * What each of `rows` gives, in a few words: "−10%", "−MNT 5,000.00" or "2 × Coffee free". An
 * amount is in the organisation's currency; the free products' names come from core at once.
 */
export const useVoucherGives = (rows: Terms[]) => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const currency = useOrgCurrency() ?? '';
  const products = useProducts(rows.map((row) => row.bonusProductId));

  return (row: Terms) => {
    if (row.voucherType === 'bonus') {
      return t('voucher-gives-bonus', '{{count}} × {{product}} free', {
        count: row.bonusCount ?? 0,
        product: products.get(row.bonusProductId ?? '')?.name ?? '',
      });
    }

    return row.kind === 'percent' ? `−${String(row.value)}%` : `−${money(row.value, currency)}`;
  };
};

const isOpen = (state: Voucher['state']) => OPEN_STATES.some((open) => open === state);

/** When a voucher stops working: its day ("No end" for none), and how soon while that is near. */
export type VoucherEnd = { day: string; soon: string | null };

/**
 * When a voucher stops working: its day, and how soon ("in 3 days") while it still works and
 * ends within a week. The time moves on each minute the page stays open.
 */
export const useVoucherEnd = () => {
  const { t } = useTranslation('sales');
  const format = useFormat();
  const now = useNow();

  return (voucher: Pick<Voucher, 'expiresAt' | 'state'>): VoucherEnd => {
    if (!voucher.expiresAt) return { day: t('voucher-no-end', 'No end'), soon: null };

    const left = voucher.expiresAt.getTime() - now;

    return {
      day: format.date(voucher.expiresAt),
      soon:
        isOpen(voucher.state) && left >= 0 && left < SOON_DAYS * DAY
          ? format.relative(voucher.expiresAt, now)
          : null,
    };
  };
};
