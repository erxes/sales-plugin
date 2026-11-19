import { z } from 'zod';
import { ERKHET_PAY_FIELDS, type erkhetPosConfigs } from '#/db/schema/erkhet.ts';
import { ORDER_TYPES, type pos, type posSlots, type productGroups } from '#/db/schema/pos.ts';
import {
  Bool,
  type Context,
  type Converted,
  firstTime,
  Id,
  Ids,
  IMPORTER,
  invalid,
  Json,
  JsonList,
  mapIds,
  mapOne,
  Num,
  paymentTypesOf,
  Text,
  When,
} from './common.ts';

/**
 * Old POS settings, their tables (slots) and menu sections (product groups). The till's
 * client token and its order password are credentials and stay behind: an admin issues a new
 * token, and the till's cashiers set the password again.
 */

const settings = (value: Record<string, unknown> | null) => value ?? {};

const LegacyPos = z.object({
  id: Id,
  name: Text,
  description: Text,
  status: Text,
  isOnline: Bool,
  pdomain: Text,
  adminIds: Ids,
  cashierIds: Ids,
  branchId: Text,
  departmentId: Text,
  allowBranchIds: Ids,
  productDetails: Ids,
  paymentTypes: JsonList,
  serviceCharge: Num,
  serviceChargeApplicableProductId: Text,
  beginNumber: Text,
  maxSkipNumber: Num,
  allowTypes: Ids,
  catProdMappings: JsonList,
  initialCategoryIds: Ids,
  kioskExcludeCategoryIds: Ids,
  kioskExcludeProductIds: Ids,
  isShowRemainder: Bool,
  checkRemainder: Bool,
  isCheckRemainder: Bool,
  checkExcludeCategoryIds: Ids,
  saveRemainder: Bool,
  banFractions: Bool,
  ebarimtConfig: Json,
  waitingScreen: Json,
  kioskMachine: Json,
  kitchenScreen: Json,
  uiOptions: Json,
  deliveryConfig: Json,
  cardsConfig: Json,
  permissionConfig: Json,
  userId: Text,
  createdAt: When,
  updatedAt: When,
});

type LegacyPosDoc = z.infer<typeof LegacyPos>;

const categoryProducts = (till: LegacyPosDoc, context: Context) =>
  till.catProdMappings.flatMap((mapping) => {
    const categoryId = Text.parse(mapping.categoryId);
    const productId = Text.parse(mapping.productId);

    return categoryId && productId
      ? [
          {
            categoryId: context.mapId('product_category', categoryId),
            productId: context.mapId('product', productId),
            code: Text.parse(mapping.code) ?? undefined,
            name: Text.parse(mapping.name) ?? undefined,
          },
        ]
      : [];
  });

export const convertPos = (doc: unknown, context: Context): Converted<typeof pos.$inferInsert> => {
  const parsed = LegacyPos.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const till = parsed.data;

  if (till.status === 'deleted') return { skip: 'deleted in old erxes' };

  const allowTypes = ORDER_TYPES.filter((type) => till.allowTypes.includes(type));

  const notes = till.allowTypes.some((type) => !allowTypes.some((known) => known === type))
    ? ['unknown order types left out']
    : [];

  return {
    notes,
    row: {
      id: till.id,
      orgId: context.orgId,
      name: till.name ?? 'Untitled POS',
      description: till.description,
      isOnline: till.isOnline,
      pdomain: till.pdomain,
      adminIds: mapIds(context, 'user', till.adminIds),
      cashierIds: mapIds(context, 'user', till.cashierIds),
      branchId: mapOne(context, 'unit', till.branchId),
      departmentId: mapOne(context, 'unit', till.departmentId),
      allowBranchIds: mapIds(context, 'unit', till.allowBranchIds),
      productDetails: till.productDetails,
      paymentTypes: paymentTypesOf(till.paymentTypes),
      serviceChargePercent: till.serviceCharge ?? 0,
      serviceChargeProductId: mapOne(context, 'product', till.serviceChargeApplicableProductId),
      beginNumber: till.beginNumber,
      maxSkipNumber: till.maxSkipNumber === null ? null : Math.trunc(till.maxSkipNumber),
      allowTypes,
      categoryProducts: categoryProducts(till, context),
      initialCategoryIds: mapIds(context, 'product_category', till.initialCategoryIds),
      kioskExcludeCategoryIds: mapIds(context, 'product_category', till.kioskExcludeCategoryIds),
      kioskExcludeProductIds: mapIds(context, 'product', till.kioskExcludeProductIds),
      showRemainder: till.isShowRemainder,
      checkRemainder: till.checkRemainder || till.isCheckRemainder,
      checkExcludeCategoryIds: mapIds(context, 'product_category', till.checkExcludeCategoryIds),
      saveRemainder: till.saveRemainder,
      banFractions: till.banFractions,
      issueEbarimt: Boolean(Text.parse(till.ebarimtConfig?.ebarimtUrl)),
      waitingScreen: settings(till.waitingScreen),
      kioskMachine: settings(till.kioskMachine),
      kitchenScreen: settings(till.kitchenScreen),
      uiOptions: settings(till.uiOptions),
      deliveryConfig: settings(till.deliveryConfig),
      cardsConfig: settings(till.cardsConfig),
      permissionConfig: settings(till.permissionConfig),
      createdBy: mapOne(context, 'user', till.userId) ?? IMPORTER,
      createdAt: firstTime(till.id, till.createdAt),
      updatedAt: firstTime(till.id, till.updatedAt, till.createdAt),
    },
  };
};

const LegacyErkhet = z.object({
  id: Id,
  userId: Text,
  createdAt: When,
  erkhetConfig: Json,
});

const payField = (value: unknown) =>
  ERKHET_PAY_FIELDS.find((field) => field === Text.parse(value)) ?? null;

/** A POS's `erkhetConfig` with `isSyncErkhet`: its orders went to Erkhet. Other keys are pay fields by payment type (`_cash`). */
export const convertPosErkhet = (
  doc: unknown,
  context: Context,
): Converted<typeof erkhetPosConfigs.$inferInsert> | null => {
  const parsed = LegacyErkhet.safeParse(doc);

  if (!parsed.success || parsed.data.erkhetConfig?.isSyncErkhet !== true) return null;

  const { id: posId, erkhetConfig: config, userId, createdAt } = parsed.data;

  const payFields = Object.fromEntries(
    Object.entries(config).flatMap(([key, value]) => {
      const field = payField(value);

      return key.startsWith('_') && key.length > 1 && field ? [[key.slice(1), field]] : [];
    }),
  );

  return {
    row: {
      id: `${posId}/erkhet`,
      orgId: context.orgId,
      posId,
      userEmail: Text.parse(config.userEmail),
      defaultPay: payField(config.defaultPay),
      payFields,
      account: Text.parse(config.account) ?? '',
      location: Text.parse(config.location) ?? '',
      createdBy: mapOne(context, 'user', userId) ?? IMPORTER,
      createdAt: firstTime(posId, createdAt),
    },
  };
};

const LegacySlot = z.object({ id: Id, posId: Text, code: Text, name: Text, option: Json });

export const convertSlot = (
  doc: unknown,
  context: Context,
): Converted<typeof posSlots.$inferInsert> => {
  const parsed = LegacySlot.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const slot = parsed.data;

  if (!slot.posId) return { skip: 'no POS' };

  if (!slot.code) return { skip: 'no code' };

  return {
    row: {
      id: slot.id,
      orgId: context.orgId,
      posId: slot.posId,
      code: slot.code,
      name: slot.name,
      option: slot.option ?? {},
      createdAt: firstTime(slot.id),
    },
  };
};

const LegacyGroup = z.object({
  id: Id,
  posId: Text,
  name: Text,
  description: Text,
  categoryIds: Ids,
  excludedCategoryIds: Ids,
  productIds: Ids,
  excludedProductIds: Ids,
  order: Num,
});

export const convertProductGroup = (
  doc: unknown,
  context: Context,
): Converted<typeof productGroups.$inferInsert> => {
  const parsed = LegacyGroup.safeParse(doc);

  if (!parsed.success) return { skip: invalid(parsed.error) };

  const group = parsed.data;

  if (!group.posId) return { skip: 'no POS' };

  return {
    row: {
      id: group.id,
      orgId: context.orgId,
      posId: group.posId,
      name: group.name ?? 'Products',
      description: group.description,
      categoryIds: mapIds(context, 'product_category', group.categoryIds),
      excludedCategoryIds: mapIds(context, 'product_category', group.excludedCategoryIds),
      productIds: mapIds(context, 'product', group.productIds),
      excludedProductIds: mapIds(context, 'product', group.excludedProductIds),
      order: Math.trunc(group.order ?? 0),
      createdAt: firstTime(group.id),
    },
  };
};
