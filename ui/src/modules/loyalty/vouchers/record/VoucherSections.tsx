import { IconPackage, IconShoppingCart } from '@tabler/icons-react';
import { PanelSection, useMoney } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Link } from 'react-router-dom';
import { DetailRow as Row } from '~/components/DetailRow.tsx';
import { paths } from '~/layout/paths.ts';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { useDates } from '~/lib/format.ts';
import { useOrgCurrency } from '~/lib/people.ts';
import { useVoucherLabels, type VoucherDetail } from '@/loyalty/vouchers/labels.ts';
import { SaleLink } from './SaleLink.tsx';
import { EndField } from './VoucherChanges.tsx';

/**
 * Which sales a discount voucher works on, kept from its campaign when given: the spend it
 * needs and whether only some products count. The campaign may have changed since.
 */
const useWorksOn = () => {
  const { t } = useTranslation('sales');
  const money = useMoney();
  const currency = useOrgCurrency() ?? '';

  return ({ restrictions }: Pick<VoucherDetail, 'restrictions'>) => {
    const { minimumSpend, maximumSpend } = restrictions;

    const some = [
      restrictions.productIds,
      restrictions.categoryIds,
      restrictions.excludeProductIds,
      restrictions.excludeCategoryIds,
    ].some((ids) => ids.length > 0);

    const parts = [
      minimumSpend !== null &&
        t('voucher-spend-from', 'Spend from {{amount}}', {
          amount: money(minimumSpend, currency),
        }),
      maximumSpend !== null &&
        t('voucher-spend-up-to', 'Spend up to {{amount}}', {
          amount: money(maximumSpend, currency),
        }),
      some && t('voucher-some-products', 'Some products only'),
    ].filter(Boolean);

    return parts.join(' · ') || t('voucher-any-sale', 'Any sale');
  };
};

/** The sales a discount works on, or how many free units are left. */
const TermsRows = ({ voucher }: { voucher: VoucherDetail }) => {
  const { t } = useTranslation('sales');
  const worksOn = useWorksOn();
  const count = voucher.bonusCount ?? 0;

  return voucher.voucherType === 'bonus' ? (
    <Row icon={IconPackage} label={t('voucher-units-left', 'Free units left')}>
      {`${String(count - voucher.bonusUsed)} / ${String(count)}`}
    </Row>
  ) : (
    <Row icon={IconShoppingCart} label={t('voucher-works-on', 'Works on')}>
      {worksOn(voucher)}
    </Row>
  );
};

/**
 * The voucher: its campaign (whose settings it opens), what it works on, where it came from, when
 * it was given and ends, and when it was used or cancelled and why. Its state and owner are under
 * its name (`VoucherSubtitle`), what it gives in its key figures.
 */
export const TermsSection = ({ voucher }: { voucher: VoucherDetail }) => {
  const { t } = useTranslation('sales');
  const labels = useVoucherLabels();
  const dates = useDates();

  return (
    <PanelSection title={t('voucher', 'Voucher')}>
      <Row icon={FIELD_ICONS.labels} label={t('campaign', 'Campaign')}>
        <Link
          className="font-medium underline underline-offset-2"
          to={paths.settingsVoucherCampaign(voucher.campaignId)}
        >
          {voucher.campaignTitle}
        </Link>
      </Row>
      <TermsRows voucher={voucher} />
      <Row icon={FIELD_ICONS.source} label={t('source', 'Source')}>
        {labels.source[voucher.source]}
      </Row>
      <Row icon={FIELD_ICONS.date} label={t('voucher-given', 'Given')}>
        {dates.dateTime(voucher.createdAt)}
      </Row>
      <EndField voucher={voucher} />
      {voucher.usedAt && (
        <Row icon={FIELD_ICONS.paid} label={t('voucher-used', 'Used')}>
          {dates.dateTime(voucher.usedAt)}
        </Row>
      )}
      {voucher.cancelledAt && (
        <Row icon={FIELD_ICONS.inactive} label={t('voucher-cancelled', 'Cancelled')}>
          {[dates.dateTime(voucher.cancelledAt), voucher.cancelReason].filter(Boolean).join(' · ')}
        </Row>
      )}
    </PanelSection>
  );
};

/** The sales it is held on or was used on, each opening on top; a bonus voucher's units on each. */
export const SalesSection = ({ voucher }: { voucher: VoucherDetail }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  if (!voucher.uses.length) return null;

  return (
    <PanelSection title={t('voucher-sales', 'Sales')}>
      <ul className="flex flex-col">
        {voucher.uses.map((use) => (
          <li key={use.id} className="flex min-h-9 min-w-0 items-center gap-2">
            <SaleLink sale={use} />
            <span className="ml-auto flex-none text-xs text-muted-foreground">
              {[
                voucher.voucherType === 'bonus' &&
                  t('voucher-free-units', '{{count}} free units', {
                    count: use.quantity,
                    defaultValue_one: '{{count}} free unit',
                  }),
                use.redeemedAt
                  ? t('voucher-used-on', 'Used {{date}}', { date: dates.date(use.redeemedAt) })
                  : t('voucher-held-open', 'Held while the sale is open'),
              ]
                .filter(Boolean)
                .join(' · ')}
            </span>
          </li>
        ))}
      </ul>
    </PanelSection>
  );
};
