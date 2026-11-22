import type { ClientConfig } from '@sales/api/pos-client';

type Product = ClientConfig['extraProducts'][number];

/** Every product the POS sells or adds, by id. */
export const productsById = (config: ClientConfig) => {
  const byId = new Map<string, Product>();

  for (const product of [
    ...config.productGroups.flatMap((group) => group.products),
    ...config.extraProducts,
  ]) {
    byId.set(product.id, product);
  }

  return byId;
};

/** The product's category and its ancestors, nearest first. */
export const categoryChain = (config: ClientConfig, categoryId: string | null) => {
  const parents = new Map(config.categories.map((category) => [category.id, category.parentId]));
  const chain: string[] = [];

  for (let id = categoryId; id && !chain.includes(id); id = parents.get(id) ?? null) {
    chain.push(id);
  }

  return chain;
};

/**
 * The add-on a taken-away product brings (a cup, a box): the POS's category mapping nearest its
 * category, preferring one whose code or name the product's has, as the old client matched.
 */
export const addOnOf = (config: ClientConfig, product: Product) => {
  for (const categoryId of categoryChain(config, product.categoryId)) {
    const mappings = config.pos.categoryProducts.filter(
      (mapping) => mapping.categoryId === categoryId,
    );

    const match =
      mappings.find((mapping) => mapping.code && product.code?.includes(mapping.code)) ??
      mappings.find(
        (mapping) => !mapping.code && mapping.name && product.name.includes(mapping.name),
      ) ??
      mappings.find((mapping) => !mapping.code && !mapping.name);

    if (match) return match.productId;
  }

  return undefined;
};
