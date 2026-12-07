import { Invoice, LoyaltyBalance, Product, ProductCategory } from '@erxes/core-contract';
import { z } from 'zod';
import { GroupRow, RuleRow } from '#/modules/ebarimt/schemas.ts';
import { EbarimtTaxpayer, OfferedGateway } from '#/modules/payments/schemas.ts';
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

/** Sales' product rules and groups: they tax the till's receipts as they tax sales' own. */
export const ReceiptRules = z.object({
  rules: z.array(
    RuleRow.pick({
      kind: true,
      productIds: true,
      categoryIds: true,
      excludeProductIds: true,
      excludeCategoryIds: true,
      stageIds: true,
      taxType: true,
      taxCode: true,
      taxPercent: true,
    }),
  ),
  groups: z.array(GroupRow.pick({ mainProductId: true, subProductId: true })),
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
  /** Core's eBarimt config the POS's receipts come from, its PosAPI and merchant; null: none, or off. */
  ebarimt: EbarimtTaxpayer.nullable(),
  receiptRules: ReceiptRules,
  /** The gateways the till offers, first shown first: the POS's own, else every active one. */
  paymentGateways: z.array(OfferedGateway),
});

export type ClientConfig = z.infer<typeof ClientConfig>;

/**
 * `GET /pos-client/config/revision`: counts the changes to the POS's config. The config carries
 * the one it was built at (`pos.configRevision`); the hub pulls again when the two differ.
 */
export const ConfigRevision = z.object({ revision: z.int().min(0) });

/** `POST /pos-client/orders`: each pushed order's id in sales, or why it was refused. */
export const PushOrdersAnswer = z.object({
  orders: z.array(
    z.object({ clientId: z.string(), id: z.string().optional(), error: z.string().optional() }),
  ),
});

/**
 * `POST /pos-client/invoices`, `/invoices/check` and `/invoices/cancel`: core's invoice for a
 * till's order, with the QR and links the payer opens.
 */
export const TillInvoice = Invoice.pick({
  id: true,
  gatewayId: true,
  status: true,
  amount: true,
  currency: true,
  paidAmount: true,
  payment: true,
});

export type TillInvoice = z.infer<typeof TillInvoice>;

/** `POST /pos-client/covers`: the cash-up's id in sales. */
export const PushCoverAnswer = z.object({ id: z.string() });

/** `GET /pos-client/covers/reopened`: the cash-ups the office sent back, by the hub's own ids. */
export const ReopenedCovers = z.object({ ids: z.array(z.string()) });

/** `POST /pos-client/covers/reopened`: the hub has opened them again. */
export const ReopenedAnswer = z.object({ ok: z.boolean() });

/** `GET /pos-client/ping`: erxes can serve the till now; a 503 while core doesn't answer. */
export const PosPing = z.object({ ok: z.boolean() });

/** One wallet's balance as core holds it: spendable, pending, the tier's name, what expires soon. */
const WireBalance = z.object({
  walletId: z.string(),
  walletName: z.string(),
  balance: z.number(),
  pending: z.number(),
  tierName: z.string().nullable(),
  archived: z.boolean(),
  expiringSoon: z.number(),
  expiringAt: When.nullable(),
});

/** `POST /pos-client/loyalty/owner`: the buyer's account in core and each wallet's balance; null: none. */
export const PosLoyaltyAccount = z.object({
  account: z
    .object({
      status: LoyaltyBalance.shape.accountStatus.unwrap(),
      balances: z.array(WireBalance),
    })
    .nullable(),
});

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

export { CoverDetail, DeliveryInfo, TerminalResult } from '#/db/schema/posPayments.ts';

export { CompanyLookup, TaxpayerCompany } from '#/modules/ebarimt/schemas.ts';

export { PosCouponCheck, PosCouponChecked } from '#/modules/loyalty/coupons/schemas.ts';

export {
  PosEarnPreview,
  PosEarnPreviewAnswer,
  PosSpendCheck,
  PosSpendCheckAnswer,
  PosSpendLimit,
  SpendLimit as PosSpendLimitAnswer,
} from '#/modules/loyalty/scores/schemas.ts';

/** The wallet a payment type pays from (`loyalty_<walletId>`); null: it pays with money. */
export { paymentWallet } from '#/modules/loyalty/scores/pointPayments.ts';

export { Owner as LoyaltyOwner } from '#/modules/loyalty/schemas.ts';

export {
  PosCheck,
  PosPricing,
  PosSchedule,
  PosScheduleQuery,
} from '#/modules/pricing/posSchemas.ts';

export {
  ClientOrder,
  PosBuyerCreate,
  PosBuyerSearch,
  PosRemainderQuery,
  PushCover,
  PushOrders,
  ReopenedAck,
  TillInvoiceCreate,
  TillInvoiceRef,
  TillReceipt,
} from './schemas.ts';
