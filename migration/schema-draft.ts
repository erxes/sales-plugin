// Draft tables for sales, written by migration/checklist.ts from the Mongoose
// schemas. Nothing imports this file: move a table into api/src/db/schema.ts when
// you port its module, pick real types (integer, enums, foreign keys), then run
// `pnpm db:generate` and add its core_enable_tenant_rls line (schema-change skill).
import { boolean, doublePrecision, index, jsonb, text, timestamp } from 'drizzle-orm/pg-core';
import { table } from '../api/src/db/table.ts';

/** From `sales_boards` (sales_api/src/modules/sales/db/definitions/boards.ts:5). */
export const salesBoards = table(
  'boards',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    name: text(), // String
    status: text(), // String
    userId: text(), // String
    archiveInProgress: boolean(), // Boolean
    order: doublePrecision(), // Number
    type: text().notNull(), // String
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_boards_org_idx').on(t.orgId)],
);

/** From `sales_pipelines` (sales_api/src/modules/sales/db/definitions/pipelines.ts:9). */
export const salesPipelines = table(
  'pipelines',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    name: text(), // String
    boardId: text(), // String
    tagId: text(), // String
    status: text(), // String
    visibility: text(), // String
    watchedUserIds: text().array(), // [String]
    memberIds: text().array(), // [String]
    bgColor: text(), // String
    startDate: timestamp({ withTimezone: true }), // Date
    endDate: timestamp({ withTimezone: true }), // Date
    metric: text(), // String
    hackScoringType: text(), // String
    templateId: text(), // String
    isCheckDate: boolean(), // Boolean
    isCheckUser: boolean(), // Boolean
    isCheckDepartment: boolean(), // Boolean
    excludeCheckUserIds: text().array(), // [String]
    numberConfig: text(), // String
    numberSize: text(), // String
    nameConfig: text(), // String
    lastNum: text(), // String
    departmentIds: text().array(), // [String]
    branchIds: text().array(), // [String]
    initialCategoryIds: text().array(), // [String]
    productIds: text().array(), // [String]
    tagIds: text().array(), // [String]
    excludeTagIds: text().array(), // [String]
    excludeCategoryIds: text().array(), // [String]
    excludeProductIds: text().array(), // [String]
    paymentIds: text().array(), // [String]
    paymentTypes: jsonb(), // [Object]
    propertyIds: text().array(), // [String]
    isPropertySelectionConfigured: boolean(), // Boolean
    userId: text(), // String
    order: doublePrecision(), // Number
    type: text().notNull(), // String
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_pipelines_org_idx').on(t.orgId)],
);

/** From `sales_stages` (sales_api/src/modules/sales/db/definitions/stages.ts:5). */
export const salesStages = table(
  'stages',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    name: text(), // String
    probability: text(), // String
    pipelineId: text(), // String
    formId: text(), // String
    status: text(), // String
    visibility: text(), // String
    code: text(), // String
    age: doublePrecision(), // Number
    memberIds: text().array(), // [String]
    canMoveMemberIds: text().array(), // [String]
    canEditMemberIds: text().array(), // [String]
    departmentIds: text().array(), // [String]
    defaultTick: boolean(), // Boolean
    refundPoints: boolean(), // Boolean
    userId: text(), // String
    order: doublePrecision(), // Number
    type: text().notNull(), // String
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_stages_org_idx').on(t.orgId)],
);

/** From `deals` (sales_api/src/modules/sales/db/definitions/deals.ts:114). */
export const salesDeals = table(
  'deals',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    parentId: text(), // String
    userId: text(), // String
    order: doublePrecision(), // Number
    name: text(), // String
    startDate: timestamp({ withTimezone: true }), // Date
    closeDate: timestamp({ withTimezone: true }), // Date
    stageChangedDate: timestamp({ withTimezone: true }), // Date
    reminderMinute: doublePrecision(), // Number
    isComplete: boolean(), // Boolean
    description: text(), // String
    assignedUserIds: text().array(), // [String]
    watchedUserIds: text().array(), // [String]
    labelIds: text().array(), // [String]
    customerId: text(), // String
    companyId: text(), // String
    attachments: jsonb(), // [attachmentSchema]
    stageId: text(), // String
    initialStageId: text(), // String
    modifiedBy: text(), // String
    searchText: text(), // String
    priority: text(), // String
    timeTrack: jsonb(), // timeTrackSchema
    status: text(), // String
    customFieldsData: jsonb(), // [customFieldSchema]
    propertiesData: jsonb(), // Mixed
    score: doublePrecision(), // Number
    number: text(), // String
    relations: jsonb(), // [relationSchema]
    tagIds: text().array(), // [String]
    branchIds: text().array(), // [String]
    departmentIds: text().array(), // [String]
    productsData: jsonb(), // [productDataSchema]
    totalAmount: doublePrecision(), // Number
    unUsedTotalAmount: doublePrecision(), // Number
    bothTotalAmount: doublePrecision(), // Number
    mobileAmount: doublePrecision(), // Number
    mobileAmounts: jsonb(), // [mobileAmountSchema]
    paymentsData: jsonb(), // Object
    extraData: jsonb(), // Object
    brokerType: text(), // String
    brokerId: text(), // String
    scoreLogIds: text().array(), // [String]
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_deals_org_idx').on(t.orgId)],
);

/** From `sales_checklists` (sales_api/src/modules/sales/db/definitions/checklists.ts:4). */
export const salesChecklists = table(
  'checklists',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    contentType: text(), // String
    order: doublePrecision(), // Number
    contentTypeId: text(), // String
    title: text(), // String
    userId: text(), // String
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_checklists_org_idx').on(t.orgId)],
);

/** From `sales_checklist_items` (sales_api/src/modules/sales/db/definitions/checklists.ts:27). */
export const salesChecklistItems = table(
  'checklist_items',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    checklistId: text(), // String
    content: text(), // String
    isChecked: boolean(), // Boolean
    userId: text(), // String
    order: doublePrecision(), // Number
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_checklist_items_org_idx').on(t.orgId)],
);

/** From `sales_pipeline_labels` (sales_api/src/modules/sales/db/definitions/labels.ts:4). */
export const salesPipelineLabels = table(
  'pipeline_labels',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    name: text(), // String
    colorCode: text(), // String
    pipelineId: text(), // String
    userId: text(), // String
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_pipeline_labels_org_idx').on(t.orgId)],
);

/** From `sales_loyalty_rules` (sales_api/src/modules/sales/db/definitions/loyaltyRules.ts:14). */
export const salesLoyaltyRules = table(
  'loyalty_rules',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    type: text().notNull(), // String
    scoreCampaignId: text().notNull(), // String
    boardId: text(), // String
    pipelineId: text(), // String
    earn: jsonb(), // placeSchema
    refund: jsonb(), // placeSchema
    createdBy: text(), // String
    updatedBy: text(), // String
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_loyalty_rules_org_idx').on(t.orgId)],
);

/** From `sales_loyalty_tier_rules` (sales_api/src/modules/sales/db/definitions/loyaltyRules.ts:44). */
export const salesLoyaltyTierRules = table(
  'loyalty_tier_rules',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    type: text().notNull(), // String
    accountTypeId: text().notNull(), // String
    bands: jsonb(), // [tierBandSchema]
    onlyUpgrade: boolean(), // Boolean
    boardId: text(), // String
    pipelineId: text(), // String
    earn: jsonb(), // placeSchema
    createdBy: text(), // String
    updatedBy: text(), // String
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_loyalty_tier_rules_org_idx').on(t.orgId)],
);

/** From `pos` (sales_api/src/modules/pos/db/definitions/pos.ts:15). */
export const salesPos = table(
  'pos',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    name: text(), // String
    description: text(), // String
    orderPassword: text(), // String
    pdomain: text(), // String
    userId: text(), // String
    createdAt: timestamp({ withTimezone: true }), // Date
    productDetails: text().array(), // [String]
    adminIds: text().array(), // [String]
    cashierIds: text().array(), // [String]
    isOnline: boolean(), // Boolean
    paymentIds: text().array(), // [String]
    serviceCharge: doublePrecision(), // Number
    serviceChargeApplicableProductId: text(), // String
    paymentTypes: jsonb(), // [Object]
    earnScoreCampaignId: text(), // String
    earnTier: jsonb(), // earnTierSchema
    acceptCoupons: boolean(), // Boolean
    onServer: boolean(), // Boolean
    branchId: text(), // String
    departmentId: text(), // String
    allowBranchIds: text().array(), // [String]
    beginNumber: text(), // String
    maxSkipNumber: doublePrecision(), // Number
    waitingScreen: jsonb(), // Object
    kioskMachine: jsonb(), // Object
    kitchenScreen: jsonb(), // Object
    uiOptions: jsonb(), // Object
    token: text(), // String
    syncInfos: jsonb(), // Object
    catProdMappings: jsonb(), // [Object]
    initialCategoryIds: text().array(), // [String]
    kioskExcludeCategoryIds: text().array(), // [String]
    kioskExcludeProductIds: text().array(), // [String]
    deliveryConfig: jsonb(), // Object
    cardsConfig: jsonb(), // Object
    permissionConfig: jsonb(), // Object
    customerCreateConfig: jsonb(), // Object
    allowTypes: text().array(), // [String]
    isShowRemainder: boolean(), // Boolean
    isCheckRemainder: boolean(), // Boolean
    checkExcludeCategoryIds: text().array(), // [String]
    saveRemainder: boolean(), // Boolean
    banFractions: boolean(), // Boolean
    status: text(), // String
    scopeBrandIds: text().array(), // [String]
  },
  (t) => [index('sales_pos_org_idx').on(t.orgId)],
);

/** From `product_groups` (sales_api/src/modules/pos/db/definitions/pos.ts:118). */
export const salesProductGroups = table(
  'product_groups',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    name: text(), // String
    description: text(), // String
    posId: text(), // String
    categoryIds: text().array(), // [String]
    productIds: text().array(), // [String]
    tagIds: text().array(), // [String]
    excludeTagIds: text().array(), // [String]
    excludedCategoryIds: text().array(), // [String]
    excludedProductIds: text().array(), // [String]
  },
  (t) => [index('sales_product_groups_org_idx').on(t.orgId)],
);

/** From `pos_orders` (sales_api/src/modules/pos/db/definitions/orders.ts:89). */
export const salesPosOrders = table(
  'pos_orders',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    createdAt: timestamp({ withTimezone: true }), // Date
    status: text(), // String
    paidDate: timestamp({ withTimezone: true }), // Date
    dueDate: timestamp({ withTimezone: true }), // Date
    number: text(), // String
    customerId: text(), // String
    customerType: text(), // String
    brokerId: text(), // String
    brokerType: text(), // String
    cashAmount: doublePrecision(), // Number
    mobileAmount: doublePrecision(), // Number
    mobileAmounts: jsonb(), // [mobileAmountSchema]
    paidAmounts: jsonb(), // [paidAmountSchema]
    totalAmount: doublePrecision(), // Number
    finalAmount: doublePrecision(), // Number
    shouldPrintEbarimt: boolean(), // Boolean
    printedEbarimt: boolean(), // Boolean
    billType: text(), // String
    billId: text(), // String
    registerNumber: text(), // String
    oldBillId: text(), // String
    type: text(), // String
    userId: text(), // String
    items: jsonb(), // [posOrderItemSchema]
    branchId: text(), // String
    departmentId: text(), // String
    subBranchId: text(), // String
    posToken: text(), // String
    posId: text(), // String
    syncedErkhet: boolean(), // Boolean
    syncErkhetInfo: text(), // String
    accountingResponse: text(), // String
    deliveryInfo: jsonb(), // Object
    description: text(), // String
    isPre: boolean(), // Boolean
    origin: text(), // String
    taxInfo: jsonb(), // Object
    convertDealId: text(), // String
    scoreLogIds: text().array(), // [String]
    returnInfo: jsonb(), // returnInfoSchema
    subscriptionInfo: jsonb(), // subscriptionInfo
    closeDate: timestamp({ withTimezone: true }), // Date
    extraInfo: jsonb(), // Mixed
  },
  (t) => [index('sales_pos_orders_org_idx').on(t.orgId)],
);

/** From `pos_slots` (sales_api/src/modules/pos/db/definitions/pos.ts:147). */
export const salesPosSlots = table(
  'pos_slots',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    name: text(), // String
    code: text(), // String
    posId: text(), // String
    option: jsonb(), // Object
  },
  (t) => [index('sales_pos_slots_org_idx').on(t.orgId)],
);

/** From `pos_covers` (sales_api/src/modules/pos/db/definitions/covers.ts:31). */
export const salesPosCovers = table(
  'pos_covers',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    posToken: text(), // String
    status: text(), // String
    beginDate: timestamp({ withTimezone: true }), // Date
    endDate: timestamp({ withTimezone: true }), // Date
    description: text(), // String
    userId: text(), // String
    details: jsonb(), // [coverDetailSchema]
    createdAt: timestamp({ withTimezone: true }), // Date
    createdBy: text(), // String
    modifiedAt: timestamp({ withTimezone: true }), // Date
    modifiedBy: text(), // String
    note: text(), // String
  },
  (t) => [index('sales_pos_covers_org_idx').on(t.orgId)],
);

/** From `ecommerce_productreview` (sales_api/src/modules/ecommerce/db/definitions/productReview.ts:4). */
export const salesEcommerceProductreview = table(
  'ecommerce_productreview',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    productId: text(), // String
    customerId: text(), // String
    review: doublePrecision(), // Number
    description: text(), // String
    info: jsonb(), // Object
    createdAt: timestamp({ withTimezone: true }), // Date
    modifiedAt: timestamp({ withTimezone: true }), // Date
  },
  (t) => [index('sales_ecommerce_productreview_org_idx').on(t.orgId)],
);

/** From `ecommerce_wishlist` (sales_api/src/modules/ecommerce/db/definitions/wishlist.ts:4). */
export const salesEcommerceWishlist = table(
  'ecommerce_wishlist',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    productId: text(), // String
    customerId: text(), // String
  },
  (t) => [index('sales_ecommerce_wishlist_org_idx').on(t.orgId)],
);

/** From `ecommerce_lastvieweditem` (sales_api/src/modules/ecommerce/db/definitions/lastViewedItem.ts:4). */
export const salesEcommerceLastvieweditem = table(
  'ecommerce_lastvieweditem',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    productId: text(), // String
    customerId: text(), // String
    modifiedAt: timestamp({ withTimezone: true }), // Date
  },
  (t) => [index('sales_ecommerce_lastvieweditem_org_idx').on(t.orgId)],
);

/** From `ecommerce_address` (sales_api/src/modules/ecommerce/db/definitions/address.ts:12). */
export const salesEcommerceAddress = table(
  'ecommerce_address',
  {
    // The Mongo `_id`, kept as text so references survive the import.
    id: text().primaryKey(),
    orgId: text().notNull(),
    alias: text(), // String
    customerId: text(), // String
    coordinate: jsonb(), // CoordinateSchema
    address1: text(), // String
    address2: text(), // String
    city: text(), // String
    district: text(), // String
    street: text(), // String
    detail: text(), // String
    more: jsonb(), // Mixed
    w3w: text(), // String
    note: text(), // String
    phone: text(), // String
    createdAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp({ withTimezone: true }).notNull().defaultNow(),
  },
  (t) => [index('sales_ecommerce_address_org_idx').on(t.orgId)],
);
