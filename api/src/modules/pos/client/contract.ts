import { Product, ProductCategory } from '@erxes/core-contract';
import { z } from 'zod';
import type { PosCheck } from '#/modules/pricing/pos.ts';
import { LinePricingRow } from '#/modules/pricing/schemas.ts';
import { Pos, PosProductGroup, PosSlot } from '../schemas.ts';

// What `/pos-client` sends and takes, as JSON on the wire: the POS hub (pos/server) imports these
// to parse every answer, so each shape is written once, here.

const When = z.coerce.date();

/** A core product as JSON: its dates arrive as ISO strings. */
const WireProduct = Product.extend({
  createdAt: When,
  updatedAt: When,
  archivedAt: When.nullable(),
});

/** A cashier or admin with a till password; the till checks a sign-in against the hash. */
export const TillUser = z.object({
  id: z.string(),
  email: z.string().nullable(),
  fullName: z.string().nullable(),
  firstName: z.string().nullable(),
  lastName: z.string().nullable(),
  isAdmin: z.boolean(),
  passwordHash: z.string(),
});

/** `GET /pos-client/config`: the POS's settings, menu, tables and till users. */
export const ClientConfig = z.object({
  pos: Pos.extend({ lastSyncedAt: When.nullable(), createdAt: When, updatedAt: When }),
  currency: z.string(),
  productGroups: z.array(
    PosProductGroup.extend({ createdAt: When, updatedAt: When, products: z.array(WireProduct) }),
  ),
  slots: z.array(PosSlot.extend({ createdAt: When })),
  categories: z.array(ProductCategory.extend({ createdAt: When })),
  users: z.array(TillUser),
  settingsUrl: z.url(),
  extraProducts: z.array(WireProduct),
});

export type ClientConfig = z.infer<typeof ClientConfig>;

/** `POST /pos-client/orders`: each pushed order's id in sales, or why it was refused. */
export const PushOrdersAnswer = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

/** `POST /pos-client/covers`: the cash-up's id in sales. */
export const PushCoverAnswer = z.object({ id: z.string() });

/** A customer or company as the till lists it. */
export const PosBuyer = z.object({
  id: z.string(),
  kind: z.enum(['customer', 'company']),
  name: z.string(),
  phone: z.string().nullable(),
  email: z.string().nullable(),
  code: z.string().nullable(),
});

export type PosBuyer = z.infer<typeof PosBuyer>;

/** `POST /pos-client/buyers/search`. */
export const PosBuyers = z.object({ buyers: z.array(PosBuyer) });

/** `POST /pos-client/pricing`'s body: the sale's lines at the POS's prices, its total and its buyer. */
export type PosPricingQuery = z.input<typeof PosCheck>;

/**
 * `POST /pos-client/pricing`: what pricing plans give each line beyond the POS base plans in its
 * prices. `value` comes off each unit; each bonus id is one free unit of that product.
 */
export const PosPricing = z.object({ lines: z.array(LinePricingRow) });

/** `POST /pos-client/remainders`: each product's stock in Erkhet, in total and by account and location. */
export const PosRemainders = z.object({
  remainders: z.array(
    z.object({
      productId: z.string(),
      remainder: z.number(),
      remainders: z.array(
        z.object({ account: z.string(), location: z.string(), remainder: z.number() }),
      ),
    }),
  ),
});

export { CompanyLookup, TaxpayerCompany } from '#/modules/ebarimt/schemas.ts';

export {
  ClientOrder,
  PosBuyerCreate,
  PosBuyerSearch,
  PosRemainderQuery,
  PushCover,
  PushOrders,
} from './schemas.ts';
