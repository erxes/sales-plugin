import { useTranslation } from 'react-i18next';
import type { ErkhetStageConfig, PayField, SyncLog } from '~/lib/types.ts';

type StageKind = ErkhetStageConfig['kind'];

type DateKind = ErkhetStageConfig['dateKind'];

type ReturnKind = ErkhetStageConfig['returnKind'];

export const PAY_FIELDS = [
  'cashAmount',
  'cardAmount',
  'card2Amount',
  'mobileAmount',
  'debtAmount',
  'debtBarterAmount',
  'preAmount',
  'insuranceAmount',
] satisfies PayField[];

export const SYNC_STATUSES = ['success', 'failed', 'pending'] satisfies SyncLog['status'][];

export const SYNC_CONTENT_TYPES = [
  'deal',
  'pos_order',
  'product',
  'customer',
  'company',
] satisfies SyncLog['contentType'][];

/** The words for Erkhet's codes, as members read them. */
export const useErkhetLabels = () => {
  const { t } = useTranslation('sales');

  return {
    payField: {
      cashAmount: t('erkhet-pay-cash', 'Cash'),
      cardAmount: t('erkhet-pay-card', 'Card'),
      card2Amount: t('erkhet-pay-card2', 'Second card'),
      mobileAmount: t('erkhet-pay-mobile', 'Bank transfer'),
      debtAmount: t('erkhet-pay-debt', 'Owed'),
      debtBarterAmount: t('erkhet-pay-barter', 'Barter'),
      preAmount: t('erkhet-pay-pre', 'Prepaid'),
      insuranceAmount: t('erkhet-pay-insurance', 'Insurance'),
    } satisfies Record<PayField, string>,
    stageKind: {
      sale: t('erkhet-kind-sale', 'Record a sale'),
      move: t('erkhet-kind-move', 'Move stock'),
      return: t('erkhet-kind-return', 'Return the sale'),
    } satisfies Record<StageKind, string>,
    dateKind: {
      now: t('erkhet-date-now', 'The day it is sent'),
      lastMove: t('erkhet-date-last-move', 'The day it entered the stage'),
      created: t('erkhet-date-created', 'The day the deal was created'),
      closeOrCreated: t('erkhet-date-close-created', 'Close date, else created'),
      closeOrMove: t('erkhet-date-close-move', 'Close date, else entered the stage'),
      firstOrMove: t('erkhet-date-first-move', 'First sync, else entered the stage'),
      firstOrCreated: t('erkhet-date-first-created', 'First sync, else created'),
    } satisfies Record<DateKind, string>,
    returnKind: {
      note: t('erkhet-return-note', 'Annul the sale'),
      sale: t('erkhet-return-sale', 'Post a sales return'),
      full: t('erkhet-return-full', 'Post a return with its payments'),
    } satisfies Record<ReturnKind, string>,
    status: {
      success: t('erkhet-synced', 'Synced'),
      failed: t('erkhet-failed', 'Failed'),
      pending: t('erkhet-sending', 'Sending'),
    } satisfies Record<SyncLog['status'], string>,
    contentType: {
      deal: t('deal', 'Deal'),
      pos_order: t('pos-order', 'POS order'),
      product: t('product', 'Product'),
      customer: t('customer', 'Customer'),
      company: t('company', 'Company'),
    } satisfies Record<SyncLog['contentType'], string>,
  };
};
