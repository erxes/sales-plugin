import type { Client } from '@sales/api';
import type { PosDetail } from '~/lib/types.ts';

/** What `pos.update` takes: every setting, since it replaces them all. */
export type PosDraft = Parameters<Client['pos']['update']>[0];

export type GroupDraft = Parameters<Client['pos']['setProductGroups']>[0]['groups'][number];

export type SlotDraft = Parameters<Client['pos']['setSlots']>[0]['slots'][number];

/** The form for a saved POS, every field as it is now. */
const draftOf = (pos: PosDetail): PosDraft => ({
  id: pos.id,
  name: pos.name,
  description: pos.description,
  isOnline: pos.isOnline,
  orderPassword: pos.orderPassword,
  pdomain: pos.pdomain,
  adminIds: pos.adminIds,
  cashierIds: pos.cashierIds,
  branchId: pos.branchId,
  departmentId: pos.departmentId,
  allowBranchIds: pos.allowBranchIds,
  productDetails: pos.productDetails,
  paymentTypes: pos.paymentTypes,
  serviceChargePercent: pos.serviceChargePercent,
  serviceChargeProductId: pos.serviceChargeProductId,
  beginNumber: pos.beginNumber,
  maxSkipNumber: pos.maxSkipNumber,
  allowTypes: pos.allowTypes,
  categoryProducts: pos.categoryProducts,
  initialCategoryIds: pos.initialCategoryIds,
  kioskExcludeCategoryIds: pos.kioskExcludeCategoryIds,
  kioskExcludeProductIds: pos.kioskExcludeProductIds,
  showRemainder: pos.showRemainder,
  checkRemainder: pos.checkRemainder,
  checkExcludeCategoryIds: pos.checkExcludeCategoryIds,
  saveRemainder: pos.saveRemainder,
  banFractions: pos.banFractions,
  issueEbarimt: pos.issueEbarimt,
  acceptCoupons: pos.acceptCoupons,
  acceptVouchers: pos.acceptVouchers,
  earnCampaignId: pos.earnCampaignId,
  earnTier: pos.earnTier,
  waitingScreen: pos.waitingScreen,
  kioskMachine: pos.kioskMachine,
  kitchenScreen: pos.kitchenScreen,
  uiOptions: pos.uiOptions,
  deliveryConfig: pos.deliveryConfig,
  cardsConfig: pos.cardsConfig,
  permissionConfig: pos.permissionConfig,
  customerCreateConfig: pos.customerCreateConfig,
});

/** The menu groups as `pos.setProductGroups` takes them back. */
export const groupsOf = (groups: PosDetail['productGroups']): GroupDraft[] =>
  groups.map((group) => ({
    id: group.id,
    name: group.name,
    description: group.description,
    categoryIds: group.categoryIds,
    excludedCategoryIds: group.excludedCategoryIds,
    productIds: group.productIds,
    excludedProductIds: group.excludedProductIds,
  }));

/** The POS page's one form: the settings, the menu and the tables. */
export type PosValues = PosDraft & { productGroups: GroupDraft[]; slots: SlotDraft[] };

export const valuesOf = (pos: PosDetail): PosValues => ({
  ...draftOf(pos),
  productGroups: groupsOf(pos.productGroups),
  slots: slotsOf(pos.slots),
});

export const slotsOf = (slots: PosDetail['slots']): SlotDraft[] =>
  slots.map((slot) => ({ id: slot.id, code: slot.code, name: slot.name, option: slot.option }));
