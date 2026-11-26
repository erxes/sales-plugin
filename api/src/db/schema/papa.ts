import {
  boolean,
  doublePrecision,
  foreignKey,
  index,
  integer,
  text,
  timestamp,
  uniqueIndex,
} from 'drizzle-orm/pg-core';
import { createdAt, emptyTextArray, id, money, orgId, updatedAt } from '../columns.ts';
import { table } from '../table.ts';
import { posOrders } from './pos.ts';

// Papa Logistic (papa.mn) delivers POS delivery orders. Sales keeps the organisation's Papa
// account and, per order, what Papa answered last; `modules/papa` checks Papa on a schedule,
// since Papa can't call a plugin route yet.

/** Papa's live API, or its test one (`PAPA_LIVE_URL`, `PAPA_TEST_URL`). */
export const PAPA_ENVIRONMENTS = ['live', 'test'] as const;

export const PAPA_SIZES = ['SMALL', 'MEDIUM', 'LARGE', 'BIG'] as const;

/** The pipeline steps a delivery moves its deal through. */
export const PAPA_DEAL_STEPS = ['sent', 'inTransit', 'delivered', 'cancelled', 'failed'] as const;

const PAPA_AUTO_SEND_STATUSES = ['sending', 'sent', 'skipped', 'failed'] as const;

/** What a delivery order lacked when it could not be sent on its own. */
export const PAPA_AUTO_SEND_MISSING = ['address', 'pin', 'phone'] as const;

/** The organisation's Papa account; none: Papa is off. */
export const papaSettings = table('papa_settings', {
  orgId: text().primaryKey(),
  environment: text({ enum: PAPA_ENVIRONMENTS }).notNull().default('test'),
  clientId: text().notNull(),
  clientSecret: text().notNull(),
  /** The Papa staff member orders are created as. */
  staffId: text().notNull(),
  /** Papa's token, kept until shortly before it runs out. */
  accessToken: text(),
  tokenExpiresAt: timestamp({ withTimezone: true }),
  updatedBy: text().notNull(),
  createdAt: createdAt(),
  updatedAt: updatedAt(),
});

/**
 * A POS order's Papa delivery: one per order. `status` is Papa's (`CONFIRM` … `COMPLETED`), or
 * `DRAFT`, `QUOTED`, `SENDING`, `FAILED` before Papa holds the order. Amounts are in the
 * smallest unit of tögrög.
 */
export const papaDeliveries = table(
  'papa_deliveries',
  {
    id: id(),
    orgId: orgId(),
    orderId: text().notNull(),
    posId: text().notNull(),
    status: text().notNull(),
    quoteId: text(),
    quoteExpiresAt: timestamp({ withTimezone: true }),
    /** Papa's fee. */
    price: money(),
    distance: text(),
    /** Minutes, as Papa estimates them. */
    duration: integer(),
    toAddress: text(),
    toLatitude: doublePrecision(),
    toLongitude: doublePrecision(),
    size: text({ enum: PAPA_SIZES }),
    papaOrderId: text(),
    code: text(),
    /** The code the driver gives at pick-up, and the receiver at drop-off. */
    pincode: text(),
    endPincode: text(),
    cargoId: text(),
    shippingId: text(),
    isPaid: boolean().notNull().default(false),
    unpaidAmount: money(),
    hasPhotoProof: boolean().notNull().default(false),
    driverName: text(),
    driverPhone: text(),
    /** Where the driver was when Papa last answered; Papa drops it once the order is over. */
    driverLatitude: doublePrecision(),
    driverLongitude: doublePrecision(),
    driverHeading: doublePrecision(),
    carType: text(),
    carPlate: text(),
    /** Papa's `car_type` values the order asked for. */
    carTypes: text().array().notNull().default(emptyTextArray),
    receiverName: text(),
    receiverPhone: text(),
    /** The note the driver got: receiver, the store's note, the goods. */
    note: text(),
    /**
     * The last create got no answer, so Papa may hold the order: the next send looks it up by
     * the order's id before it creates another.
     */
    createUncertain: boolean().notNull().default(false),
    error: text(),
    sentBy: text(),
    sentAt: timestamp({ withTimezone: true }),
    deliveredAt: timestamp({ withTimezone: true }),
    closedAt: timestamp({ withTimezone: true }),
    cancelReason: text(),
    cancelledBy: text(),
    /** The step the order's delivery deal is at, for `dealPapaOrderId`; a resend starts over. */
    dealStep: text({ enum: PAPA_DEAL_STEPS }),
    dealPapaOrderId: text(),
    dealError: text(),
    /** The automatic send, when the POS sends paid delivery orders on its own. */
    autoSend: text({ enum: PAPA_AUTO_SEND_STATUSES }),
    autoSendMissing: text({ enum: PAPA_AUTO_SEND_MISSING }).array(),
    /** When Papa was last asked about the order. */
    checkedAt: timestamp({ withTimezone: true }),
    createdAt: createdAt(),
    updatedAt: updatedAt(),
  },
  (t) => [
    uniqueIndex('sales_papa_deliveries_org_order_key').on(t.orgId, t.orderId),
    index('sales_papa_deliveries_org_status_idx').on(t.orgId, t.status),
    index('sales_papa_deliveries_org_sent_idx').on(t.orgId, t.sentAt),
    foreignKey({
      columns: [t.orgId, t.orderId],
      foreignColumns: [posOrders.orgId, posOrders.id],
      name: 'sales_papa_deliveries_order_fk',
    }).onDelete('cascade'),
  ],
);
