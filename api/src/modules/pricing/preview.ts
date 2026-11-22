import type { Product } from '@erxes/core-contract';
import type { PluginMember } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import type { z } from 'zod';
import { config } from '#/config.ts';
import type { pricingPlans } from '#/db/schema/pricing.ts';
import { lookupProducts, orgCurrency } from '#/modules/deals/catalog.ts';
import type { LinePricing, LoadedPlans, PricingQuery } from './check.ts';
import { baseDiscounts, type BasePlans } from './discounts.ts';
import { audienceHolds } from './eligibility.ts';
import { type PricingLookups, pricingLookups } from './lookups.ts';
import { priceLines } from './price.ts';
import { type Loaded, loadTry, type Place, type Sale } from './preview.service.ts';
import { allowedProducts } from './products.ts';
import type { PricedItem } from './rules.ts';
import { momentFromLocal, scheduleMatch } from './schedule.ts';
import type { PREVIEW_BLOCKS, PreviewInput, PreviewRow } from './schemas.ts';

// Trying a plan as it is being edited: the sale is priced by the rules a real one goes through,
// with the draft saved in a transaction that is then rolled back (`preview.service.ts`).

type Plan = typeof pricingPlans.$inferSelect;

type Input = z.infer<typeof PreviewInput>;

type Block = (typeof PREVIEW_BLOCKS)[number];

/** The loaded plans, less every plan but `planId`. */
const onlyPlan = <T extends { plans: Plan[] }>(loaded: T, planId: string): T => ({
  ...loaded,
  plans: loaded.plans.filter((plan) => plan.id === planId),
});

type Bases = { posBase: LoadedPlans | null; pipelineBase: BasePlans | null };

/** What base price plans take off each line's core price, and which plans they are. */
const baseChanges = async (
  bases: Bases,
  sale: Sale & Place,
  products: Map<string, Product>,
  lookups: PricingLookups,
) => {
  // A POS bakes its base plans into each product's price, added up, for anyone.
  if (bases.posBase) {
    const priced = await priceLines(
      bases.posBase,
      {
        ...sale,
        prioritizeRule: 'only',
        totalAmount: 0,
        customer: undefined,
        broker: undefined,
        items: sale.items.map((item) => ({ ...item, quantity: 1 })),
      },
      lookups,
      sale.date,
    );

    return new Map(
      priced.map((line) => [
        line.itemId,
        { value: line.value, plans: line.reasons.map((reason) => reason.planName) },
      ]),
    );
  }

  // A deal's line takes the best pipeline base price where the deal is.
  if (bases.pipelineBase) {
    const best = await baseDiscounts(bases.pipelineBase, products, lookups, sale.currency);

    return new Map(
      sale.items.map((item) => {
        const base = best.get(item.productId);

        return [item.itemId, { value: base?.discount ?? 0, plans: base ? [base.plan.name] : [] }];
      }),
    );
  }

  return new Map<string, { value: number; plans: string[] }>();
};

/** What keeps the draft from pricing the sale, by its own settings. */
const blocksOf = async (
  { draft, opens, place }: Loaded,
  input: Input,
  moments: { checkout: Date; orderCreated?: Date | undefined },
  lookups: PricingLookups,
): Promise<Block[]> => {
  const audience = await audienceHolds(draft, input, lookups);

  const names =
    draft.branchIds.length > 0 ||
    draft.departmentIds.length > 0 ||
    Boolean(draft.boardId) ||
    Boolean(draft.pipelineId);

  const blocks: [Block, boolean][] = [
    ['dates', !opens.dates],
    ['place', !opens.here],
    [
      'priority',
      (draft.priority === 'posBase' && place.kind !== 'pos') ||
        (draft.priority === 'pipelineBase' && place.kind !== 'deal'),
    ],
    ['basePlace', draft.priority === 'pipelineBase' && !names],
    ['buyer', !audience.buyer],
    ['broker', !audience.broker],
    ['schedule', draft.activeWindows.length > 0 && !scheduleMatch(draft, moments, config.timeZone)],
  ];

  return blocks.flatMap(([block, blocked]) => (blocked ? [block] : []));
};

/** Settings that close the plan to the sale altogether; buyers and schedule are read per line. */
const CLOSED: Block[] = ['dates', 'place', 'priority', 'basePlace'];

const byItem = (lines: LinePricing[]) => new Map(lines.map((line) => [line.itemId, line]));

type Given = Map<string, Pick<LinePricing, 'value' | 'bonusProductIds'>>;

const nothing = (): Given => new Map();

/** What the draft gives each line alone: a base price plan its change, else its checkout discount. */
const draftAlone = async (
  loaded: Loaded,
  sale: Sale & Place,
  checkout: PricingQuery,
  products: Map<string, Product>,
  lookups: PricingLookups,
): Promise<Given> => {
  const { id, priority } = loaded.draft;

  if (priority === 'posBase' || priority === 'pipelineBase') {
    const own = await baseChanges(
      {
        posBase: loaded.posBase && onlyPlan(loaded.posBase, id),
        pipelineBase: loaded.pipelineBase && onlyPlan(loaded.pipelineBase, id),
      },
      sale,
      products,
      lookups,
    );

    return new Map([...own].map(([itemId, { value }]) => [itemId, { value, bonusProductIds: [] }]));
  }

  return byItem(await priceLines(onlyPlan(loaded.checkout, id), checkout, lookups, checkout.date));
};

/** Bonus ids as products and how many of each. */
const bonusesOf = (ids: string[], names: Map<string, Product>) =>
  [...Map.groupBy(ids, (id) => id)].map(([productId, each]) => ({
    productId,
    name: names.get(productId)?.name ?? productId,
    quantity: each.length,
  }));

/** The checkout and the order's start on the organisation's clock, or now. */
const momentsOf = (input: Input) => {
  const checkout = input.at ? momentFromLocal(input.at, config.timeZone) : new Date();

  const orderCreated = input.orderCreatedAt
    ? momentFromLocal(input.orderCreatedAt, config.timeZone)
    : undefined;

  if (!checkout || orderCreated === null) {
    throw new ORPCError('BAD_REQUEST', { message: 'Times are YYYY-MM-DDTHH:mm' });
  }

  return { checkout, orderCreated };
};

/**
 * The sale priced as if the draft were saved and active: the price where it is made (with the
 * POS or pipeline base prices there), what every plan takes off at checkout, what the draft
 * gives alone, and what of the draft keeps it from pricing the sale.
 */
export const previewSale = async (
  member: PluginMember,
  input: Input,
): Promise<z.infer<typeof PreviewRow>> => {
  const { orgId } = member;
  const moments = momentsOf(input);
  const ids = [...new Set(input.items.map((item) => item.productId))];
  const [currency, products] = await Promise.all([orgCurrency(orgId), lookupProducts(orgId, ids)]);

  const listed: PricedItem[] = input.items.map((item, index) => ({
    ...item,
    itemId: String(index),
    price: products.get(item.productId)?.price ?? 0,
  }));

  const sale: Sale = {
    date: moments.checkout,
    orderCreatedAt: moments.orderCreated,
    totalAmount: 0,
    currency,
    customer: input.customer,
    broker: input.broker,
    items: listed,
  };

  const loaded = await loadTry(member, input, sale);
  const lookups = pricingLookups(orgId);
  const here = { ...sale, ...loaded.place };
  const base = await baseChanges(loaded, here, products, lookups);

  const items = listed.map((item) => ({
    ...item,
    price: Math.max(0, item.price - (base.get(item.itemId)?.value ?? 0)),
  }));

  const checkout: PricingQuery = {
    ...here,
    prioritizeRule: 'exclude',
    totalAmount: Math.round(items.reduce((sum, item) => sum + item.price * item.quantity, 0)),
    items,
  };

  const blocks = await blocksOf(loaded, input, moments, lookups);

  const [together, alone, inPlan] = await Promise.all([
    priceLines(loaded.checkout, checkout, lookups, moments.checkout).then(byItem),
    blocks.some((block) => CLOSED.includes(block))
      ? nothing()
      : draftAlone(loaded, here, checkout, products, lookups),
    allowedProducts(loaded.draft, ids, lookups).then((allowed) => new Set(allowed)),
  ]);

  const bonusIds = [...together.values(), ...alone.values()].flatMap(
    (line) => line.bonusProductIds,
  );

  const names = new Map([...products, ...(await lookups.products(bonusIds))]);

  return {
    active: input.plan.status === 'active',
    blocks,
    at: moments.checkout,
    timeZone: config.timeZone,
    window: scheduleMatch(loaded.draft, moments, config.timeZone)?.window ?? null,
    lines: items.map((item) => {
      const own = alone.get(item.itemId);
      const all = together.get(item.itemId);

      return {
        itemId: item.itemId,
        productId: item.productId,
        name: products.get(item.productId)?.name ?? item.productId,
        quantity: item.quantity,
        listPrice: products.get(item.productId)?.price ?? 0,
        price: item.price,
        basePlans: base.get(item.itemId)?.plans ?? [],
        inPlan: inPlan.has(item.productId),
        planDiscount: own?.value ?? 0,
        planBonus: bonusesOf(own?.bonusProductIds ?? [], names),
        discount: all?.value ?? 0,
        bonus: bonusesOf(all?.bonusProductIds ?? [], names),
        reasons: all?.reasons ?? [],
      };
    }),
  };
};
