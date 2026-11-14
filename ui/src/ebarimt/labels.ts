import { useTranslation } from 'react-i18next';
import type { ContentType, PaymentCode, ReceiptStatus, TaxType } from '../lib/types.ts';

/** eBarimt takes tögrög only. */
export const MNT = 'MNT';

export const RECEIPT_STATUSES = [
  'success',
  'failed',
  'pending',
  'unsent',
] satisfies ReceiptStatus[];

export const CONTENT_TYPES = ['deal', 'pos_order'] satisfies ContentType[];
export const TAX_TYPES = ['VAT_ABLE', 'VAT_FREE', 'VAT_ZERO', 'NOT_SEND'] satisfies TaxType[];
export const PAYMENT_CODES = ['CASH', 'PAYMENT_CARD'] satisfies PaymentCode[];

/** The words for eBarimt's codes, as members read them. */
export const useEbarimtLabels = () => {
  const { t } = useTranslation('sales');

  return {
    status: {
      success: t('receipt-success', 'Issued'),
      failed: t('receipt-failed', 'Failed'),
      pending: t('receipt-pending', 'Sending'),
      unsent: t('receipt-unsent', 'Not sent'),
    } satisfies Record<ReceiptStatus, string>,
    contentType: {
      deal: t('deal', 'Deal'),
      pos_order: t('pos-order', 'POS order'),
    } satisfies Record<ContentType, string>,
    taxType: {
      VAT_ABLE: t('tax-vat-able', 'With VAT'),
      VAT_FREE: t('tax-vat-free', 'VAT-free'),
      VAT_ZERO: t('tax-vat-zero', '0% VAT'),
      NOT_SEND: t('tax-not-send', 'Not sent to eBarimt'),
    } satisfies Record<TaxType, string>,
    paymentCode: {
      CASH: t('pay-cash', 'Cash'),
      PAYMENT_CARD: t('pay-card', 'Card'),
    } satisfies Record<PaymentCode, string>,
  };
};

export const isOneOf = <T extends string>(values: readonly T[], value: string | null): value is T =>
  values.some((one) => one === value);
