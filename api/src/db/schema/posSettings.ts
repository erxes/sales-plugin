import { z } from 'zod';
import { Id, Ids } from '#/modules/shared.ts';
import { PAPA_SIZES } from './papa.ts';

// The POS settings kept as JSON on `sales_pos` (pos.ts): most only the till reads; sales reads
// the deal ones.

/** The kitchen screen: whether the till has one, when an order reaches it, and a ticket per order. */
export interface KitchenScreen {
  isActive?: boolean;
  /** `paid`: once paid; `click`: when the cashier presses Order; none: either. */
  showType?: 'paid' | 'click' | null;
  isPrint?: boolean;
}

/** The pick-up screen: how long a ready number stays up (`time`, minutes) or how many show (`count`). */
export interface WaitingScreen {
  isActive?: boolean;
  type?: 'time' | 'count' | null;
  value?: number | null;
  /** A page shown under the numbers, such as a menu or an ad. */
  contentUrl?: string;
}

/** The till's look: its logo, the receipt's icon and its main colour (`#5629b6`). */
export interface UiOptions {
  logo?: string;
  receiptIcon?: string;
  colors?: { primary?: string };
}

/** A discount the cashier types on the till, up to `directDiscountLimit` percent of the order. */
export interface StaffPermissions {
  directDiscount?: boolean;
  directDiscountLimit?: number;
}

/** What admins and cashiers may do beyond selling. */
export interface PermissionConfig {
  admins?: StaffPermissions;
  cashiers?: StaffPermissions & { seeReport?: boolean };
}

/** Each paid order becomes a deal in `stageId`; none: orders make no deal. */
export const CardsConfig = z.object({
  /** The pipeline the settings page picks the stage from; the stage alone decides. */
  pipelineId: Id.nullish(),
  stageId: Id.nullish(),
  assignedUserIds: Ids.optional(),
});

export type CardsConfig = z.infer<typeof CardsConfig>;

/** Papa's vehicle groups a POS offers drivers in: cars, or on foot, mopeds and bicycles. */
export const PAPA_CAR_GROUPS = ['car', 'light'] as const;

/** The deal stage for each step of a Papa delivery; a step without one moves nothing. */
const PapaStages = z.object({
  sent: Id.nullish(),
  inTransit: Id.nullish(),
  delivered: Id.nullish(),
  cancelled: Id.nullish(),
  failed: Id.nullish(),
});

/**
 * Papa delivers this POS's delivery orders from its pick-up address (`addressId`, one of the
 * Papa account's). `autoSend`: a paid delivery order goes to Papa on its own.
 */
export const PapaConfig = z.object({
  enabled: z.boolean().default(false),
  autoSend: z.boolean().default(false),
  addressId: Id.nullish(),
  categoryId: Id.nullish(),
  conditionId: Id.nullish(),
  size: z.enum(PAPA_SIZES).nullish(),
  carGroups: z.array(z.enum(PAPA_CAR_GROUPS)).max(2).optional(),
  stages: PapaStages.optional(),
});

export type PapaConfig = z.infer<typeof PapaConfig>;

/**
 * Delivery orders: the till adds `productId` to each, and once done one becomes a deal in
 * `stageId`, with the delivery's location as `lat,lng` in the deal's `locationFieldId` field.
 */
export const DeliveryConfig = z.object({
  productId: Id.nullish(),
  pipelineId: Id.nullish(),
  stageId: Id.nullish(),
  assignedUserIds: Ids.optional(),
  watcherIds: Ids.optional(),
  locationFieldId: Id.nullish(),
  papa: PapaConfig.optional(),
});

export type DeliveryConfig = z.infer<typeof DeliveryConfig>;
