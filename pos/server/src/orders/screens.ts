import type { ClientConfig } from '@sales/api/pos-client';

// The kitchen and waiting screen settings, with what an unset one means.

export const kitchenScreen = ({ pos }: ClientConfig) => ({
  isActive: pos.kitchenScreen.isActive ?? false,
  showType: pos.kitchenScreen.showType ?? '',
  isPrint: pos.kitchenScreen.isPrint ?? false,
});

/** Admins see the report; cashiers when the POS lets them. */
export const mayReport = ({ pos }: ClientConfig, userId: string) =>
  pos.adminIds.includes(userId) ||
  (pos.cashierIds.includes(userId) && (pos.permissionConfig.cashiers?.seeReport ?? false));
