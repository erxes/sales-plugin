import type { Product } from '@erxes/core-contract';
import { passCoreError } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { asc, eq } from 'drizzle-orm';
import { config } from '#/config.ts';
import { core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { pos, posSlots, productGroups } from '#/db/schema/pos.ts';
import { logger } from '#/logger.ts';
import {
  activeRate,
  lookupProducts,
  orgCurrency,
  orgDay,
  productCategories,
  productsInCategory,
  withSubcategories,
} from '#/modules/deals/catalog.ts';
import {
  activeGateways,
  ebarimtConfigsOf,
  offeredGateways,
  pickEbarimt,
} from '#/modules/payments/payments.service.ts';
import { EbarimtTaxpayer, OfferedGateway } from '#/modules/payments/schemas.ts';
import { receiptGroups, taxOfLines } from '#/modules/ebarimt/tax.ts';
import { withPosBase } from '#/modules/pricing/pos.ts';
import { columnsOf } from '#/modules/shared.ts';
import { convertAmount } from '#/money.ts';
import { passwordHashes } from '../passwords.ts';
import { posFor } from '../pos.service.ts';
import type { ReceiptTax } from './contract.ts';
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
 * The till sells in the organisation's `currency`: a product priced in another takes the sync
 * day's rate, asked of core once per currency, and one whose currency has none is left out, as
 * when core refuses to say (the owner hasn't let sales read rates yet). Core out of reach fails
 * the sync, so the hub keeps the menu it has.
 */
const inOrgCurrency = async ({ orgId, posId }: PosRef, currency: string) => {
  const day = await orgDay(orgId);
  const asked = new Map<string, ReturnType<typeof activeRate>>();

  const rateOf = (other: string) => {
    const found =
      asked.get(other) ??
      activeRate(orgId, day, other, currency).catch((error: unknown) => {
        if (!(error instanceof ORPCError) || error.status >= 500) throw error;

        logger.warn({ err: error, orgId, posId, currency: other }, 'POS menu: rate refused');

        return null;
      });

    asked.set(other, found);

    return found;
  };

  return async (products: Product[]) =>
    (
      await Promise.all(
        products.map(async (product) => {
          if (product.currency === currency) return [product];

          const rate = await rateOf(product.currency);

          if (!rate || rate.mainCurrency !== currency) {
            logger.warn(
              { orgId, posId, productId: product.id, currency: product.currency, day },
              'POS menu: no exchange rate for the product, left out',
            );

            return [];
          }

          const price = convertAmount(product.price, rate.rate, product.currency, currency);

          return [{ ...product, price, currency }];
        }),
      )
    ).flat();
};

/**
 * How the till taxes what it sells, asked of core once per sync: the POS's eBarimt config, each
 * of the products core's product rules tax otherwise, and core's groups of those products.
 */
const receiptTaxOf = async (
  orgId: string,
  ebarimtId: string,
  productIds: string[],
): Promise<ReceiptTax> => {
  const ids = [...new Set(productIds)];

  const [tax, groups] = await Promise.all([
    taxOfLines(orgId, ebarimtId, ids),
    receiptGroups(orgId),
  ]);

  const sold = new Set(ids);

  return {
    taxInfo: tax.taxInfo,
    products: Object.fromEntries(
      ids.flatMap((id, index) => {
        const exception = tax.lines[index];

        return exception ? [[id, exception] as const] : [];
      }),
    ),
    groups: groups.filter((group) => sold.has(group.mainProductId) && sold.has(group.subProductId)),
  };
};

/**
 * Retired with `receiptRules`: `receiptTax` for hubs before it, which tax by sales' old rules and
 * by `ebarimt`'s percents. A product taxed otherwise is a rule of its own.
 */
const forOldHubs = (tax: ReceiptTax | null) => ({
  percents: {
    vatPercent: tax?.taxInfo.vatPercent ?? 0,
    cityTaxPercent: tax?.taxInfo.ctaxPercent ?? 0,
  },
  receiptRules: {
    rules: Object.entries(tax?.products ?? {}).map(([productId, line]) => ({
      kind: line.taxType ? ('vat' as const) : ('ctax' as const),
      productIds: [productId],
      categoryIds: [],
      excludeProductIds: [],
      excludeCategoryIds: [],
      stageIds: [],
      taxType: line.taxType,
      taxCode: line.taxCode,
      taxPercent: line.taxType ? null : line.ctaxPercent,
    })),
    groups: tax?.groups ?? [],
  },
});

/**
 * Whether erxes can serve the till now: core answers for the POS's organisation, uncached. A 503
 * when it doesn't, so the till turns off what needs erxes (buyers, loyalty, online payments).
 */
export const pingCore = async ({ orgId }: PosRef) => {
  await core.forOrg(orgId).organizations.current().catch(passCoreError('core'));

  return { ok: true };
};

/**
 * Everything a POS client needs to sell: its settings, its menu with core's
 * products, its tables, the products its settings name (service charge,
 * category add-ons), its eBarimt config and how core taxes what it sells, and its payment gateways.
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
  const converted = await inOrgCurrency({ orgId, posId }, currency);

  // Its POS base pricing plans are in the prices it sells at.
  const priced = async (products: Product[]) =>
    withPosBase(orgId, settings, currency, await converted(products));

  const menu = await Promise.all(
    groups.map(async ({ orgId: _orgId, ...fields }) => ({
      ...fields,
      products: await priced(await productsOfGroup(orgId, { ...fields, orgId })),
    })),
  );

  const extraIds = settings.categoryProducts.map((mapping) => mapping.productId);
  const [gateways, configs] = await Promise.all([activeGateways(orgId), ebarimtConfigsOf(orgId)]);
  const picked = pickEbarimt(configs, settings.ebarimtId);
  const ebarimt = picked?.status === 'active' ? picked : null;

  if (settings.serviceChargeProductId) extraIds.push(settings.serviceChargeProductId);

  const extraProducts = extraIds.length
    ? await priced([...(await lookupProducts(orgId, extraIds)).values()])
    : [];

  const receiptTax = ebarimt
    ? await receiptTaxOf(orgId, ebarimt.id, [
        ...menu.flatMap((group) => group.products.map((product) => product.id)),
        ...extraProducts.map((product) => product.id),
      ])
    : null;

  const old = forOldHubs(receiptTax);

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
    extraProducts,
    // Only what the hub needs: core's own fields (gateway settings) stay in core.
    ebarimt: ebarimt && { ...EbarimtTaxpayer.parse(ebarimt), ...old.percents },
    receiptTax,
    receiptRules: old.receiptRules,
    paymentGateways: offeredGateways(gateways, settings.paymentGatewayIds).gateways.map((gateway) =>
      OfferedGateway.parse(gateway),
    ),
  };
};
