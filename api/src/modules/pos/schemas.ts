import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import {
  ORDER_STATUSES,
  ORDER_TYPES,
  pos,
  posCovers,
  posOrderLines,
  posOrders,
  posSlots,
  productGroups,
} from '#/db/schema/pos.ts';
import { PaymentType } from '#/modules/pipelines/schemas.ts';
import { FilterParam } from '@erxes/plugin-sdk/filter';
import { Id, Ids, Name } from '#/modules/shared.ts';

export const Pos = createSelectSchema(pos).omit({ orgId: true });
export const PosProductGroup = createSelectSchema(productGroups).omit({ orgId: true });
export const PosSlot = createSelectSchema(posSlots).omit({ orgId: true });
export const PosOrder = createSelectSchema(posOrders).omit({ orgId: true });
export const PosOrderLine = createSelectSchema(posOrderLines).omit({ orgId: true });
export const PosCover = createSelectSchema(posCovers).omit({ orgId: true });

const Text = z.string().trim().max(2000);
const Settings = z.record(z.string(), z.unknown());

const Url = z.string().trim().max(1000);

export const KitchenScreen = z.object({
  isActive: z.boolean().optional(),
  showType: z.enum(['paid', 'click']).nullish(),
  isPrint: z.boolean().optional(),
});

export const WaitingScreen = z.object({
  isActive: z.boolean().optional(),
  type: z.enum(['time', 'count']).nullish(),
  value: z.int().min(0).max(10_000).nullish(),
  contentUrl: Url.optional(),
});

export const UiOptions = z.object({
  logo: Url.optional(),
  receiptIcon: Url.optional(),
  colors: z
    .object({
      primary: z
        .string()
        .regex(/^#[0-9a-fA-F]{6}$/, 'A colour such as #5629b6')
        .optional(),
    })
    .optional(),
});

const StaffPermissions = z.object({
  directDiscount: z.boolean().optional(),
  directDiscountLimit: z.number().min(0).max(100).optional(),
});

export const PermissionConfig = z.object({
  admins: StaffPermissions.optional(),
  cashiers: StaffPermissions.extend({ seeReport: z.boolean().optional() }).optional(),
});

export const PosFields = z.object({
  name: Name,
  description: Text.nullish(),
  isOnline: z.boolean().default(false),
  orderPassword: z.string().max(100).nullish(),
  pdomain: z.string().trim().max(300).nullish(),
  adminIds: Ids.default([]),
  cashierIds: Ids.default([]),
  /** Sales' own branch and department; orders taken here carry them. */
  branchId: Id.nullish(),
  departmentId: Id.nullish(),
  allowBranchIds: Ids.default([]),
  productDetails: z.array(z.string().trim().min(1).max(100)).max(50).default([]),
  paymentTypes: z.array(PaymentType).max(30).default([]),
  serviceChargePercent: z.number().min(0).max(100).default(0),
  serviceChargeProductId: Id.nullish(),
  beginNumber: z.string().trim().max(30).nullish(),
  maxSkipNumber: z.int().min(0).max(100_000).nullish(),
  allowTypes: z.array(z.enum(ORDER_TYPES)).max(ORDER_TYPES.length).default([]),
  categoryProducts: z
    .array(
      z.object({
        categoryId: Id,
        productId: Id,
        code: z.string().max(100).optional(),
        name: z.string().max(200).optional(),
      }),
    )
    .max(200)
    .default([]),
  initialCategoryIds: Ids.default([]),
  kioskExcludeCategoryIds: Ids.default([]),
  kioskExcludeProductIds: Ids.default([]),
  showRemainder: z.boolean().default(false),
  checkRemainder: z.boolean().default(false),
  checkExcludeCategoryIds: Ids.default([]),
  saveRemainder: z.boolean().default(false),
  banFractions: z.boolean().default(false),
  issueEbarimt: z.boolean().default(false),
  acceptCoupons: z.boolean().default(false),
  /** The cashier picks the buyer's vouchers, and their bonus vouchers give free units by themselves. */
  acceptVouchers: z.boolean().default(false),
  /** Paid orders earn this score campaign's points for their buyer. */
  earnCampaignId: Id.nullish(),
  /** Paid orders set the buyer's tier in this wallet by the order's amount. */
  earnTier: z
    .object({
      walletId: Id,
      bands: z
        .array(
          z.object({
            tier: z.string().min(1).max(64),
            min: z.number().min(0).nullish(),
            max: z.number().min(0).nullish(),
          }),
        )
        .min(1)
        .max(50),
      onlyUpgrade: z.boolean().default(false),
    })
    .nullish(),
  waitingScreen: WaitingScreen.default({}),
  kioskMachine: Settings.default({}),
  kitchenScreen: KitchenScreen.default({}),
  uiOptions: UiOptions.default({}),
  deliveryConfig: Settings.default({}),
  cardsConfig: Settings.default({}),
  permissionConfig: PermissionConfig.default({}),
  customerCreateConfig: Settings.default({}),
});

export const GroupInput = z.object({
  /** An existing group keeps its id; a new one has none. */
  id: Id.optional(),
  name: Name,
  description: Text.nullish(),
  categoryIds: Ids.default([]),
  excludedCategoryIds: Ids.default([]),
  productIds: Ids.default([]),
  excludedProductIds: Ids.default([]),
});

export const SlotInput = z.object({
  id: Id.optional(),
  code: z.string().trim().min(1).max(50),
  name: z.string().trim().max(200).nullish(),
  option: Settings.default({}),
});

const Day = z.coerce.date();

/** The order list's filters; summaries and product sales take the same ones. */
export const OrderFilters = z.object({
  posId: Id.optional(),
  /** Number, origin or description. */
  search: z.string().trim().max(200).optional(),
  paidFrom: Day.optional(),
  paidTo: Day.optional(),
  createdFrom: Day.optional(),
  createdTo: Day.optional(),
  /** Paid orders only, or unpaid only. */
  paid: z.boolean().optional(),
  /** A cashier; `me` is the member, `none` orders without one. */
  userId: z.union([z.literal('me'), z.literal('none'), Id]).optional(),
  /** The filter bar's conditions on the fields in `orderFilterFields`. */
  filter: FilterParam.optional(),
  /** Orders these customers or companies bought (a relation tab's contacts). */
  customerIds: Ids.optional(),
  companyIds: Ids.optional(),
  types: z.array(z.enum(ORDER_TYPES)).max(ORDER_TYPES.length).optional(),
  statuses: z.array(z.enum(ORDER_STATUSES)).max(ORDER_STATUSES.length).optional(),
  excludeStatuses: z.array(z.enum(ORDER_STATUSES)).max(ORDER_STATUSES.length).optional(),
  dealId: Id.optional(),
  /** Orders of this branch or department, or of teams under it. */
  branchId: Id.optional(),
  departmentId: Id.optional(),
});

export type OrderFilters = z.infer<typeof OrderFilters>;

/** Money in the smallest unit. */
export const Amount = z.int().min(0).max(Number.MAX_SAFE_INTEGER);

export const PaidAmount = z.object({
  type: z.string().trim().min(1).max(50),
  amount: Amount,
  info: Settings.optional(),
});

export const Payments = z.object({
  cashAmount: Amount.default(0),
  mobileAmount: Amount.default(0),
  paidAmounts: z.array(PaidAmount).max(30).default([]),
});

export type Payments = z.infer<typeof Payments>;

/** What the order's payments add up to. */
export const paidTotal = (payments: Payments) =>
  payments.cashAmount +
  payments.mobileAmount +
  payments.paidAmounts.reduce((sum, paid) => sum + paid.amount, 0);
