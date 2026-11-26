import { useTranslation } from 'react-i18next';

/** What each Papa status means to staff; erxes' own before Papa holds the order. */
export const usePapaStatusLabels = (): Record<string, string> => {
  const { t } = useTranslation('sales');

  return {
    DRAFT: t('papa-draft', 'Not priced'),
    QUOTED: t('papa-quoted', 'Priced'),
    SENDING: t('papa-sending', 'Sending'),
    FAILED: t('papa-failed-send', 'Send failed'),
    NEW: t('papa-new', 'Created'),
    CONFIRM: t('papa-confirm', 'Looking for a driver'),
    CREATING_SHIPPING: t('papa-accepted', 'Driver accepted'),
    START: t('papa-start', 'On the way'),
    END: t('papa-end', 'Delivered'),
    COMPLETED: t('papa-completed', 'Delivered and paid'),
    USER_CANCELLED: t('papa-user-cancelled', 'Cancelled by us'),
    CANCELLED: t('papa-cancelled', 'Cancelled by Papa'),
    EXPIRED: t('papa-expired', 'No driver took it'),
  };
};

/** The deal steps a delivery moves its deal through. */
export const usePapaStepLabels = () => {
  const { t } = useTranslation('sales');

  return {
    sent: t('papa-step-sent', 'Sent to Papa'),
    inTransit: t('papa-step-in-transit', 'In transit'),
    delivered: t('papa-step-delivered', 'Delivered'),
    cancelled: t('papa-step-cancelled', 'Cancelled by us'),
    failed: t('papa-step-failed', 'Failed'),
  } as const;
};

export const usePapaSizeLabels = () => {
  const { t } = useTranslation('sales');

  return {
    SMALL: t('papa-small', 'Small'),
    MEDIUM: t('papa-medium', 'Medium'),
    LARGE: t('papa-large', 'Large'),
    BIG: t('papa-big', 'Extra large'),
  } as const;
};

/** Statuses the store can still cancel from (`modules/papa/mapping.ts` CANCELLABLE). */
export const PAPA_CANCELLABLE = ['NEW', 'CONFIRM', 'CREATING_SHIPPING'];

/** Statuses a delivery can be priced again from: never sent, or ended. */
export const PAPA_RESENDABLE = [
  'DRAFT',
  'QUOTED',
  'FAILED',
  'USER_CANCELLED',
  'CANCELLED',
  'EXPIRED',
];
