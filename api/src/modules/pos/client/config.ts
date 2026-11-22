import type { Product } from '@erxes/core-contract';
import { asc, eq } from 'drizzle-orm';
import { config } from '#/config.ts';
import { withOrg } from '#/db/client.ts';
import { pos, posSlots, productGroups } from '#/db/schema/pos.ts';
import {
  lookupProducts,
  orgCurrency,
  productCategories,
  productsInCategory,
  withSubcategories,
} from '#/modules/deals/catalog.ts';
import { withPosBase } from '#/modules/pricing/pos.ts';
import { columnsOf } from '#/modules/shared.ts';
import { passwordHashes } from '../passwords.ts';
import { posFor } from '../pos.service.ts';
import { tillUsers } from './users.ts';

type Group = typeof productGroups.$inferSelect;

export interface PosRef {
  orgId: string;
  posId: string;
}

/** Active core products in the group's categories (and their subcategories) and its picked products. */
const productsOfGroup = async (orgId: string, group: Group) => {
  const [included, excluded] = await Promise.all([
    withSubcategories(orgId, group.categoryIds),
    withSubcategories(orgId, group.excludedCategoryIds),
  ]);

  const skipCategories = new Set(excluded);
  const skipProducts = new Set(group.excludedProductIds);
  const found = new Map<string, Product>();

  const [byCategory, named] = await Promise.all([
    Promise.all(
      included
        .filter((id) => !skipCategories.has(id))
        .map((categoryId) => productsInCategory(orgId, categoryId)),
    ),
    lookupProducts(orgId, group.productIds),
  ]);

  for (const product of [...byCategory.flat(), ...named.values()]) {
    found.set(product.id, product);
  }

  return [...found.values()].filter(
    (product) =>
      product.status === 'active' &&
      !skipProducts.has(product.id) &&
      !(product.categoryId && skipCategories.has(product.categoryId)),
  );
};

/** The categories the menu's products sit in, and their ancestors. */
const menuCategories = async (orgId: string, products: Product[]) => {
  const all = await productCategories(orgId);
  const byId = new Map(all.map((category) => [category.id, category]));
  const kept = new Set<string>();

  for (const product of products) {
    for (let id = product.categoryId; id && !kept.has(id); id = byId.get(id)?.parentId ?? null) {
      kept.add(id);
    }
  }

  return all.filter((category) => kept.has(category.id));
};

/**
 * Everything a POS client needs to sell: its settings, its menu with core's
 * products, its tables, and the products its settings name (service charge,
 * category add-ons).
 */
export const clientConfig = async ({ orgId, posId }: PosRef) => {
  const { settings, groups, slots, hashes } = await withOrg(orgId, async (tx) => {
    await tx.update(pos).set({ lastSyncedAt: new Date() }).where(eq(pos.id, posId));

    const found = await posFor(tx, posId);

    return {
      settings: found,
      hashes: await passwordHashes(tx, [...found.cashierIds, ...found.adminIds]),
      groups: await tx
        .select()
        .from(productGroups)
        .where(eq(productGroups.posId, posId))
        .orderBy(asc(productGroups.order)),
      slots: await tx
        .select(columnsOf(posSlots))
        .from(posSlots)
        .where(eq(posSlots.posId, posId))
        .orderBy(asc(posSlots.code)),
    };
  });

  const currency = await orgCurrency(orgId);
  // Its POS base pricing plans are in the prices it sells at.
  const priced = (products: Product[]) => withPosBase(orgId, settings, currency, products);

  const menu = await Promise.all(
    groups.map(async ({ orgId: _orgId, ...fields }) => ({
      ...fields,
      products: await priced(await productsOfGroup(orgId, { ...fields, orgId })),
    })),
  );

  const extraIds = settings.categoryProducts.map((mapping) => mapping.productId);

  if (settings.serviceChargeProductId) extraIds.push(settings.serviceChargeProductId);

  return {
    pos: settings,
    currency,
    productGroups: menu,
    slots,
    /** The menu's categories with their ancestors, for the till's category tree. */
    categories: await menuCategories(
      orgId,
      menu.flatMap((group) => group.products),
    ),
    users: await tillUsers(orgId, settings, hashes),
    /** The POS's settings page in erxes, for the till's "Go to Settings". */
    settingsUrl: `${config.coreUiOrigin}/sales/settings/pos/${posId}`,
    extraProducts: extraIds.length
      ? await priced([...(await lookupProducts(orgId, extraIds)).values()])
      : [],
  };
};
