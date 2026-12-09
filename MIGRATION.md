# Migrating sales to the new core

From erxes/erxes `HEAD` (f83fdc6069), `sales_api` and `sales_ui`.
475 items, 114 of them gaps. Follow `.agents/skills/plugin-migrate`: one module at a time,
tick an item once it works on the new core and its old bugs and workarounds are gone, and tick a gap once filed, ending its line with `(filed <issue url>)`.

The old UI imports 125 symbols from `ui-modules` in 136 files; the host has no `ui-modules`, so each page rebuilds them from `erxes-ui`. Its old-to-new component table is `packages/ui/MIGRATION.md` in erxes (branch `postgre`).
GraphQL types (79) are listed in `migration/inventory.json` for reference; procedures replace them.

## Plugin-wide

### Pages

- [x] `/sales/:posId/orders` (OrdersMain) `sales_ui/src/modules/pos/Main.tsx:87` → `/sales/pos/:posId/orders`: filters, summary, load-more table
- [x] `/sales/:posId/covers` (CoversMain) `sales_ui/src/modules/pos/Main.tsx:89` → `/sales/pos/:posId/covers`

### Tables

- [x] `sales_teams` and `sales_team_members` from old core's `departments`, `branches` and the members' `departmentIds` and `branchIds` (sent to core once with `units.import`): a read-only copy of core's branches and departments
- [x] pipelines `departmentIds`, `branchIds`, `isCheckDepartment` → `only_team_deals`; stages `departmentIds`; deals `departmentIds`, `branchIds`; deal lines, POS and POS orders `branchId`, `departmentId`: ids in `sales_teams`, unchanged by the import

### Core calls

- [ ] sales `deal.getFilterParams` → plugin-owned `a direct function call` `sales_api/src/apollo/subscription.ts:44`
- [x] sales `pos.health_check` → plugin-owned `a direct function call` `sales_api/src/initWorker.ts:20` → dropped: the POS client pulls and pushes over HTTP
- [x] posclient `posclient.<lastAction>` → **gap**: plugins cannot call posclient; listen to its events instead `sales_api/src/initWorker.ts:61` → the POS client pulls config and pushes orders and covers over /pos-client
- [ ] posclient `posclient.paymentCallbackClient` → **gap**: plugins cannot call posclient; listen to its events instead `sales_api/src/main.ts:69`
- [ ] core `products.updateProducts` → **gap**: not in migration/core-map.ts yet `sales_api/src/meta/beforeResolvers.ts:52`
- [ ] core `fields.find` → plugin-owned `sales_fields` (core custom fields cover customers, companies and products) `sales_api/src/meta/documents.ts:60`
- [x] core `<module>.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/meta/export/utils.ts:146` → contract `users.list`, `customers.list`, `companies.list` by ids, for the CSV export
- [ ] core `productCategories.findOne` → **gap**: not in migration/core-map.ts yet `sales_api/src/meta/productUtils.ts:143`

### Routes

- [x] GET `/pos-init` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:14` → `GET /pos-client/config`, signed with the POS token
- [x] POST `/pos-sync-config` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:15` → `GET /pos-client/config`, signed with the POS token
- [x] GET `/get-pos-token` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:16` → dropped: a token is shown once by `pos.create`/`pos.issueClientToken`, only its hash is kept
- [x] GET `/ecommerce-init` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:19` → not ported: ecommerce is out of this plugin’s scope
- [x] GET `/ecommerce-product-summary` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:20` → not ported: ecommerce is out of this plugin’s scope
- [x] GET `/ecommerce-last-viewed` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:21` → not ported: ecommerce is out of this plugin’s scope
- [x] GET `/ecommerce-wishlist` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:22` → not ported: ecommerce is out of this plugin’s scope
- [x] GET `/ecommerce-addresses` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:23` → not ported: ecommerce is out of this plugin’s scope
- [x] GET `/ecommerce-product-reviews` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:24` → not ported: ecommerce is out of this plugin’s scope
- [x] POST `/ecommerce-bulk-operations` → **gap**: a public route, and core can't yet tell a public request's organisation `sales_api/src/routes.ts:25` → not ported: ecommerce is out of this plugin’s scope

### Workers and crons

- [ ] `sales_api/src/initWorker.ts` (path) → plugin-owned: a job in the API process

### Registrations

- [x] import-export `sales:sales.deals` (export) → **gap**: core's import and export cover contacts only `sales_api/src/main.ts:163` → `deals.export` and `deals.import`: CSV from the deals page header
- [x] import-export `sales:pos.posOrders` (export) → **gap**: core's import and export cover contacts only `sales_api/src/main.ts:168` (gap: core's import and export cover contacts only)
- [x] import-export `sales:pos.posItems` (export) → **gap**: core's import and export cover contacts only `sales_api/src/main.ts:173` (gap: core's import and export cover contacts only)
- [x] notification `dealAssignee` (deals) → sdk `manifest.notificationKinds` `sales_api/src/meta/notifications.ts:16` → `sales.deal.assigned`
- [x] notification `dealUpdated` (deals) → sdk `manifest.notificationKinds` `sales_api/src/meta/notifications.ts:21` → `sales.deal.moved`, to watchers
- [ ] notification `dealStatus` (deals) → sdk `manifest.notificationKinds` `sales_api/src/meta/notifications.ts:26`
- [x] permission `showDeals` (deal) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:18` → `sales.deal.view`
- [x] permission `dealsAdd` (deal) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:24` → `sales.deal.manage`
- [x] permission `dealsEdit` (deal) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:25` → `sales.deal.manage`
- [x] permission `dealsProductsEdit` (deal) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:26` → `sales.deal.manage`
- [x] permission `dealsProductsDelete` (deal) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:31` → `sales.deal.manage`
- [x] permission `dealsRemove` (deal) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:36` → `sales.deal.remove`
- [x] permission `dealsWatch` (deal) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:41` → `sales.deal.view`: anyone who sees a deal can watch it
- [x] permission `dealsArchive` (deal) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:46` → `sales.deal.archive`
- [x] permission `dealsExportManage` (deal) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:51` → `sales.deal.export`, and `sales.deal.import` for the import
- [x] permission `boardsAdd` (board) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:65` → `sales.board.manage`
- [x] permission `boardsArchive` (board) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:70` → `sales.board.manage`
- [x] permission `boardsEdit` (board) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:76` → `sales.board.manage`
- [x] permission `boardsRemove` (board) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:81` → `sales.board.manage`
- [x] permission `updateTimeTracking` (board) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:86` → `sales.deal.track_time`
- [x] permission `pipelinesAdd` (pipeline) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:100` → `sales.board.manage`
- [x] permission `pipelinesEdit` (pipeline) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:105` → `sales.pipeline.manage`
- [x] permission `pipelinesWatch` (pipeline) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:110` → `sales.deal.view`
- [x] permission `stagesEdit` (stage) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:124` → `sales.pipeline.manage`
- [x] permission `stagesRemove` (stage) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:129` → `sales.pipeline.manage`
- [x] permission `itemsSort` (stage) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:134` → `sales.deal.manage`
- [x] permission `checklistsAdd` (checklist) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:148` → `sales.deal.manage`
- [x] permission `checklistsEdit` (checklist) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:153` → `sales.deal.manage`
- [x] permission `checklistsRemove` (checklist) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:158` → `sales.deal.manage`
- [x] permission `pipelineLabelsAdd` (pipelineLabel) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:172` → `sales.pipeline.manage`
- [x] permission `pipelineLabelsEdit` (pipelineLabel) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:177` → `sales.pipeline.manage`
- [x] permission `pipelineLabelsRemove` (pipelineLabel) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:182` → `sales.pipeline.manage`
- [ ] permission `showTemplates` (pipelineTemplate) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:196`
- [ ] permission `templatesAdd` (pipelineTemplate) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:202`
- [ ] permission `templatesEdit` (pipelineTemplate) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:207`
- [ ] permission `templatesRemove` (pipelineTemplate) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:212`
- [x] permission `posRead` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:227` → `sales.pos.view`
- [x] permission `posOrderRead` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:233` → `sales.pos_order.view`
- [x] permission `posCoversRead` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:239` → `sales.pos_cover.view`
- [x] permission `posAdd` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:246` → `sales.pos.manage`
- [x] permission `posEdit` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:247` → `sales.pos.manage`
- [x] permission `posRemove` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:248` → `sales.pos.manage`
- [x] permission `posOrderChangePayments` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:249` → `sales.pos_order.change_payments`
- [x] permission `productGroupsBulkInsert` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:254` → `sales.pos.manage`
- [x] permission `posSlotBulkUpdate` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:259` → `sales.pos.manage`
- [x] permission `posCoversEdit` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:264` → `sales.pos_cover.manage`
- [x] permission `posCoversRemove` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:269` → `sales.pos_cover.manage`
- [x] permission `posItemsExportManage` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:274` (gap: core's import and export cover contacts only)
- [x] permission `posOrdersExportManage` (pos) → sdk `manifest.permissions` (<plugin>.<record>.<verb>; own/team/all reach stays in the plugin) `sales_api/src/meta/permissions.ts:279` (gap: core's import and export cover contacts only)
- [ ] default role `sales:admin` → **gap**: core roles are its own; a plugin cannot ship a role with grants `sales_api/src/meta/permissions.ts:289`
- [ ] default role `sales:user` → **gap**: core roles are its own; a plugin cannot ship a role with grants `sales_api/src/meta/permissions.ts:383`
- [ ] default role `sales:viewer` → **gap**: core roles are its own; a plugin cannot ship a role with grants `sales_api/src/meta/permissions.ts:420`
- [x] automation trigger `POS order event` → sdk `manifest.events` (published with core_publish_event()) `sales_api/src/modules/pos/meta/automations/constants.ts:172` → `sales.pos_order.created`/`sales.pos_order.paid`
- [ ] automation action `Create POS order` → sdk `manifest.actions` (POST <api>/automations/actions/<type>, verifyCoreCall()) `sales_api/src/modules/pos/meta/automations/constants.ts:187`
- [ ] segment `orders` → **gap**: core has no segments for plugins `sales_api/src/modules/pos/meta/posSegmentConfigs.ts:5`
- [x] automation trigger `Sales pipeline` → sdk `manifest.events` (published with core_publish_event()) `sales_api/src/modules/sales/meta/automations/constants.ts:444` → `sales.deal.created`
- [ ] automation trigger `Deal reaches stage probability` → sdk `manifest.events` (published with core_publish_event()) `sales_api/src/modules/sales/meta/automations/constants.ts:455`
- [x] automation trigger `Deal stage changed` → sdk `manifest.events` (published with core_publish_event()) `sales_api/src/modules/sales/meta/automations/constants.ts:469` → `sales.deal.moved`
- [x] automation action `Create deal` → sdk `manifest.actions` (POST <api>/automations/actions/<type>, verifyCoreCall()) `sales_api/src/modules/sales/meta/automations/constants.ts:485` → `sales.deal.create`
- [x] automation action `Create sales checklist` → sdk `manifest.actions` (POST <api>/automations/actions/<type>, verifyCoreCall()) `sales_api/src/modules/sales/meta/automations/constants.ts:501` → `sales.checklist.create`
- [ ] segment `deals` → **gap**: core has no segments for plugins `sales_api/src/modules/sales/meta/segments/segmentConfigs.ts:24`

### Environment

- [ ] `ALLOW_OFFLINE_POS` → api/src/config.ts `sales_api/src/modules/pos/utils.ts:83`
- [ ] `GET_CP_TOKEN` → api/src/config.ts `sales_api/src/modules/pos/routes.ts:327`
- [ ] `TIMEZONE` → api/src/config.ts `sales_api/src/modules/sales/graphql/resolvers/queries/boards.ts:417`

## deals

### Pages

- [x] `/sales/` (DealsMain) `sales_ui/src/modules/deals/Main.tsx:15` → redirects to the first pipeline's board
- [x] `/sales/deals` (DealsMain) `sales_ui/src/modules/deals/Main.tsx:16` → deals board and list (`ui/src/modules/deals`)
- [x] `/sales/deals` (DealsMain) `sales_ui/src/modules/Main.tsx:41` → deals board and list (`ui/src/modules/deals`)
- [x] `/sales/deals/loyalty` (DealsLoyaltyPoints) `sales_ui/src/modules/Main.tsx:42` → core's loyalty programmes keep the entries (`loyalty.entries`), on each customer's and company's Points tab; a deal stands on its Loyalty tab (`loyaltyPoints.ofDeal`)
- [x] `/sales/deals` (DealsSettings) `sales_ui/src/pages/SalesSettingsIndexPage.tsx:47` → `/sales/settings/boards` and `/sales/settings/pipelines/:id`

## ecommerce

### Tables

- [x] `sales_ecommerce_productreview` from collection `ecommerce_productreview` (8 fields, draft `salesEcommerceProductreview` in migration/schema-draft.ts) `sales_api/src/modules/ecommerce/db/definitions/productReview.ts:4` → not ported: ecommerce is out of this plugin’s scope
- [x] `sales_ecommerce_wishlist` from collection `ecommerce_wishlist` (3 fields, draft `salesEcommerceWishlist` in migration/schema-draft.ts) `sales_api/src/modules/ecommerce/db/definitions/wishlist.ts:4` → not ported: ecommerce is out of this plugin’s scope
- [x] `sales_ecommerce_lastvieweditem` from collection `ecommerce_lastvieweditem` (4 fields, draft `salesEcommerceLastvieweditem` in migration/schema-draft.ts) `sales_api/src/modules/ecommerce/db/definitions/lastViewedItem.ts:4` → not ported: ecommerce is out of this plugin’s scope
- [x] `sales_ecommerce_address` from collection `ecommerce_address` (16 fields, draft `salesEcommerceAddress` in migration/schema-draft.ts) `sales_api/src/modules/ecommerce/db/definitions/address.ts:12` → not ported: ecommerce is out of this plugin’s scope

### Procedures

- [x] query `address` → procedure `ecommerce.address` (returns `Address`) `sales_api/src/modules/ecommerce/graphql/schema/address.ts:44` → not ported: ecommerce is out of this plugin’s scope
- [x] query `addressList` → procedure `ecommerce.addressList` (returns `[Address]`) `sales_api/src/modules/ecommerce/graphql/schema/address.ts:44` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `addressAdd` → procedure `ecommerce.addressAdd` (returns `Address`) `sales_api/src/modules/ecommerce/graphql/schema/address.ts:65` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `addressUpdate` → procedure `ecommerce.addressUpdate` (returns `Address`) `sales_api/src/modules/ecommerce/graphql/schema/address.ts:65` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `addressRemove` → procedure `ecommerce.addressRemove` (returns `Address`) `sales_api/src/modules/ecommerce/graphql/schema/address.ts:65` → not ported: ecommerce is out of this plugin’s scope
- [x] query `lastViewedItems` → procedure `ecommerce.lastViewedItems` (returns `[LastViewedItem]`) `sales_api/src/modules/ecommerce/graphql/schema/lastViewedItem.ts:16` → not ported: ecommerce is out of this plugin’s scope
- [x] query `cpLastViewedItems` → procedure `ecommerce.cpLastViewedItems` (returns `[LastViewedItem]`) `sales_api/src/modules/ecommerce/graphql/schema/lastViewedItem.ts:16` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `lastViewedItemAdd` → procedure `ecommerce.lastViewedItemAdd` (returns `LastViewedItem`) `sales_api/src/modules/ecommerce/graphql/schema/lastViewedItem.ts:22` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `lastViewedItemRemove` → procedure `ecommerce.lastViewedItemRemove` (returns `LastViewedItem`) `sales_api/src/modules/ecommerce/graphql/schema/lastViewedItem.ts:22` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `cpLastViewedItemAdd` → procedure `ecommerce.cpLastViewedItemAdd` (returns `LastViewedItem`) `sales_api/src/modules/ecommerce/graphql/schema/lastViewedItem.ts:22` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `cpLastViewedItemRemove` → procedure `ecommerce.cpLastViewedItemRemove` (returns `LastViewedItem`) `sales_api/src/modules/ecommerce/graphql/schema/lastViewedItem.ts:22` → not ported: ecommerce is out of this plugin’s scope
- [x] query `productReview` → procedure `ecommerce.productReview` (returns `AverageReview`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:26` → not ported: ecommerce is out of this plugin’s scope
- [x] query `productReviews` → procedure `ecommerce.productReviews` (returns `[ProductReview]`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:26` → not ported: ecommerce is out of this plugin’s scope
- [x] query `cpProductReviews` → procedure `ecommerce.cpProductReviews` (returns `[ProductReview]`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:26` → not ported: ecommerce is out of this plugin’s scope
- [x] query `cpProductReview` → procedure `ecommerce.cpProductReview` (returns `AverageReview`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:26` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `productReviewAdd` → procedure `ecommerce.productReviewAdd` (returns `ProductReview`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:45` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `productReviewUpdate` → procedure `ecommerce.productReviewUpdate` (returns `ProductReview`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:45` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `productReviewRemove` → procedure `ecommerce.productReviewRemove` (returns `ProductReview`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:45` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `cpProductReviewAdd` → procedure `ecommerce.cpProductReviewAdd` (returns `ProductReview`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:45` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `cpProductReviewUpdate` → procedure `ecommerce.cpProductReviewUpdate` (returns `ProductReview`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:45` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `cpProductReviewRemove` → procedure `ecommerce.cpProductReviewRemove` (returns `ProductReview`) `sales_api/src/modules/ecommerce/graphql/schema/productReview.ts:45` → not ported: ecommerce is out of this plugin’s scope
- [x] query `wish` → procedure `ecommerce.wish` (returns `Wish`) `sales_api/src/modules/ecommerce/graphql/schema/wishlist.ts:10` → not ported: ecommerce is out of this plugin’s scope
- [x] query `wishlist` → procedure `ecommerce.wishlist` (returns `[Wish]`) `sales_api/src/modules/ecommerce/graphql/schema/wishlist.ts:10` → not ported: ecommerce is out of this plugin’s scope
- [x] query `cpWishlist` → procedure `ecommerce.cpWishlist` (returns `[Wish]`) `sales_api/src/modules/ecommerce/graphql/schema/wishlist.ts:10` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `wishlistAdd` → procedure `ecommerce.wishlistAdd` (returns `Wish`) `sales_api/src/modules/ecommerce/graphql/schema/wishlist.ts:17` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `wishlistUpdate` → procedure `ecommerce.wishlistUpdate` (returns `Wish`) `sales_api/src/modules/ecommerce/graphql/schema/wishlist.ts:17` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `wishlistRemove` → procedure `ecommerce.wishlistRemove` (returns `Wish`) `sales_api/src/modules/ecommerce/graphql/schema/wishlist.ts:17` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `cpWishlistAdd` → procedure `ecommerce.cpWishlistAdd` (returns `Wish`) `sales_api/src/modules/ecommerce/graphql/schema/wishlist.ts:17` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `cpWishlistUpdate` → procedure `ecommerce.cpWishlistUpdate` (returns `Wish`) `sales_api/src/modules/ecommerce/graphql/schema/wishlist.ts:17` → not ported: ecommerce is out of this plugin’s scope
- [x] mutation `cpWishlistRemove` → procedure `ecommerce.cpWishlistRemove` (returns `Wish`) `sales_api/src/modules/ecommerce/graphql/schema/wishlist.ts:17` → not ported: ecommerce is out of this plugin’s scope

### Core calls

- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/graphql/resolvers/queries/lastViewedItem.ts:16` → not ported: ecommerce is out of this plugin’s scope
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/graphql/resolvers/queries/lastViewedItem.ts:51` → not ported: ecommerce is out of this plugin’s scope
- [x] core `products.findOne` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/graphql/resolvers/queries/wishlist.ts:16` → not ported: ecommerce is out of this plugin’s scope
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/graphql/resolvers/queries/wishlist.ts:39` → not ported: ecommerce is out of this plugin’s scope
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/graphql/resolvers/queries/wishlist.ts:72` → not ported: ecommerce is out of this plugin’s scope
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/trpc/ecommerce.ts:216` → not ported: ecommerce is out of this plugin’s scope
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/trpc/ecommerce.ts:329` → not ported: ecommerce is out of this plugin’s scope
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/utils.ts:21` → not ported: ecommerce is out of this plugin’s scope
- [x] core `customers.find` → contract `customers.list` (member needs contacts.view; no plugin scope lists customers) `sales_api/src/modules/ecommerce/utils.ts:57` → not ported: ecommerce is out of this plugin’s scope
- [x] core `productCategories.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/utils.ts:92` → not ported: ecommerce is out of this plugin’s scope
- [x] core `productCategories.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/utils.ts:120` → not ported: ecommerce is out of this plugin’s scope
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/utils.ts:172` → not ported: ecommerce is out of this plugin’s scope
- [x] core `configs.findOne` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/ecommerce/utils.ts:292` → not ported: ecommerce is out of this plugin’s scope

## ebarimt

From `mongolian_api/src/modules/ebarimt` and its `configs`, so sales needs no Mongolian plugin.
Code in `api/src/modules/ebarimt`, tables in `api/src/db/schema/ebarimt.ts`.

- [x] config `EBARIMT` → `sales_ebarimt_settings`, one row per organisation; off until saved (`ebarimt.settings`, `ebarimt.saveSettings`)
- [x] configs `stageInEbarimt`, `returnStageInEbarimt` → `sales_ebarimt_stage_configs`, one per stage, `put` or `return`, with overrides of the settings, payment codes and prepaid (`preTax`) payment types (`ebarimt.stageConfigs`, `ebarimt.saveStageConfig`, `ebarimt.removeStageConfig`)
- [x] config `dealBillType` → `buyer` rules: a deal property picks person or company, another holds the registration number; else the deal's company code
- [x] collection `ebarimt_product_rules` → core's eBarimt product rules (Settings › Integrations › eBarimt), which `ebarimt.taxInfo` answers for a sale's lines; the deal or POS order and its lines keep the answer (`taxInfo`). Sales' own `sales_ebarimt_product_rules` is retired and unread; a stage that taxed otherwise picks its own eBarimt config
- [x] collection `ebarimt_product_groups` → core's eBarimt product groups (`ebarimt.productGroups`); `sales_ebarimt_product_groups` is retired and unread
- [x] collection `putresponses` → `sales_ebarimt_receipts`, amounts in the smallest unit, `content_type` deal or pos_order, return and replace links (`ebarimt.receipts`, `ebarimt.receipt`, `ebarimt.receiptTotals`)
- [x] `afterMutations` on deal move → `queueDealReceipt` in `moveDeal` and `createDeal`, run after commit; one receipt per stage entry (unique `key`); a failure is stored on the receipt and logged, never fails the move
- [x] `PutResponses.putData` → `issueReceipt(orgId, { contentType, contentId, key, ... })`, reusable by POS orders; re-entering a stage replaces the earlier receipt (`inactiveId`)
- [x] `PutResponses.returnBill` → `returnReceipts`; manual return `ebarimt.returnReceipt`; manual resend of a failed receipt `ebarimt.resend`
- [x] `getCompanyInfo` / `companyCheckCode` → `ebarimt.findCompany`
- [x] `skipEbarimt` → `skip`: receipts are built and kept as `unsent`; NOT_SEND (inner) lines become their own `unsent` receipt
- [x] `ebarimtResponded` subscription → event `sales.ebarimt.issued` (the UI reads receipts by deal)
- [x] `sendEbarimtEmail` → `sendEmail` in the `sales.ebarimt.issued` payload; core has no plugin email API, so an automation sends it
- [x] `posInEbarimt` per-POS settings and the POS order hook → with POS orders (`issueReceipt` takes `pos_order`) → the POS form's `issueEbarimt`; the organisation's eBarimt settings do the rest
- [ ] receipt print layout (`headerText`, `footerText`, `withDescription`) → UI

## erkhet

From `mongolian_api/src/modules/erkhet` and its `configs`, so sales needs no Mongolian plugin.
Code in `api/src/modules/erkhet`, tables in `api/src/db/schema/erkhet.ts` (migrations 0007, 0009),
settings at `/sales/settings/erkhet`, history at `/sales/erkhet/history`, stock at `/sales/erkhet/remainders`.

- [x] config `ERKHET` → `sales_erkhet_settings`, one row per organisation; the secret and token never leave the server (`erkhet.settings`, `erkhet.saveSettings`)
- [x] configs `ebarimtConfig`, `stageInMoveConfig`, `returnEbarimtConfig` → `sales_erkhet_stage_configs`, one per stage, kind `sale`, `move` or `return`, with pay fields per pipeline payment type, date kind, return kind, VAT and city tax overrides, eBarimt rules and a deal property for refusals (`erkhet.stageConfigs`, `erkhet.saveStageConfig`, `erkhet.removeStageConfig`)
- [x] stage move rules → `moveRules` by branch and department; **gap**: no rules by product category, core categories have no code
- [x] config `posOrderErkhetConfig` (per POS) → `sales_erkhet_pos_configs`, one per POS (`erkhet.posConfigs`, `erkhet.savePosConfig`, `erkhet.removePosConfig`)
- [x] collection `synclogs` → `sales_erkhet_sync_logs`, one per change (unique `key`); the stored request has no credentials (`erkhet.syncLogs`, `erkhet.syncLog`)
- [x] `afterMutations` on deal create and move → `queueDealErkhet` in the change's transaction, sent after commit; a stage entry sends once
- [x] `afterMutPosOrder` → `queuePosErkhet` when the POS client pushes a paid order, and its return once returned
- [x] retries → core's job `erkhet.sync` sends again while Erkhet is unreachable; a refusal waits for a member's `erkhet.retry`
- [x] products, customers and companies to Erkhet (`productToErkhet`, `customerToErkhet`) → core's `core.product.*`, `core.customer.*`, `core.company.*` events; entries without a code are skipped
- [x] tax data (`productsByTaxType`, `ebarimtData`) → each line's exception to the sale's eBarimt `taxInfo` (a deal's asked of core when it is sent, a POS order's as its till taxed it), and the eBarimt stage's prepaid payment types
- [x] `toCheckSynced` → `erkhet.checkSynced`, and "Check in Erkhet" on a sync
- [x] `toSyncDeals`, `toSyncOrders` → `erkhet.syncDeals`, `erkhet.syncOrders` (API only; no UI yet)
- [x] `syncHistories`, `syncHistoriesCount` → `erkhet.syncLogs` with the filter bar
- [x] `erkhetRemainders` → `erkhet.remainders` by a POS's account and location, or by those given; **gap**: config `remainderConfig` (by pipeline) is not ported
- [x] posOrders `syncedErkhet`, `syncErkhetInfo` → the order's sync logs
- [ ] `toCheckProducts`, `toCheckCategories`, `toSyncProducts`, `toSyncCategories` (inventory from Erkhet into the catalog) → needs core's catalog write API
- [ ] `erkhetDebt` → not ported
- [ ] `userToErkhet` (members to Erkhet) → not ported
- [ ] `incomeData` (purchase income), `loansTransactionToErkhet` → out of scope with purchases and loans
- [ ] worker emails need the new `users:read` scope approved; until then documents go without them

## productPlaces

From v2's `packages/plugin-productplaces-api` and `plugin-productplaces-ui` (erxes `master`),
which `mongolian_api/src/modules/productPlaces` carried on, and their stage configs. Code in
`api/src/modules/places`, table in `api/src/db/schema/places.ts`, settings at
`/sales/settings/places`.

- [x] configs `dealsProductsDataSplit`, `dealsProductsDataPlaces`, `dealsProductsDataPrint` → `sales_stage_places`, one row per stage (`places.list`, `places.save`, `places.remove`)
- [x] settings pages `/erxes-plugin-product-places/settings/stage`, `split`, `print` (one list of configs each, keyed by stage) → one page per stage at `/sales/settings/places/:id`, in tabs: Stage, Packages, Places, Slips; rules fold to a line saying what they take and where it goes, and move up and down, since the last match wins
- [x] trying a stage's rules → **new**: the page's Try it tab (`places.preview`) shows where lines of some products would go, and by which rule, before saving
- [x] `afterDealStageChanged` → `applyPlaces` in the move's transaction, before eBarimt reads the lines
- [x] `handleSplit` → whole packages and loose units become two lines; the package size is a product Data Extensions field the stage names by id (core products have no sub-units), and a fixed discount is shared by quantity
- [x] `handlePlace` / `setPlace` → the last matching rule gives the line its branch and department; rules match categories with their subcategories, excluded products and categories, quantity and unit price bounds, and less than or at least a package. The old checks kept only the last bound set and left out excluded products only beside a category; every bound and exclusion holds now, and Save refuses a rule with no place or a range with no room
- [x] place and split conditions by product tags and segments → core's product tags (`tagIds`, `excludeTagIds`) and shared product views, the old segments (`viewIds`), as pricing plans read them; rules saved before take none (migration `0028_place_scopes`). The old UI saved segments under a key the API never read
- [x] the deal's branches and departments → merged with its lines' ones, where the old plugin replaced them
- [x] `handlePrint` and `productPlacesResponded` → `places.slips` and the deal sheet's "Print slips": the member prints when ready instead of a pop-up on the mover's screen; with no print groups, one slip per branch and department the lines went to. A slip names when the deal came into the stage, the buyer (its company with the code, else its customer), and each line's product code and unit price
- [x] `handlePricing` (`checkPricing`) → a move that splits or places lines prices the deal again before its receipt (`followLines`); each line prices at its own branch and department, as `checkPricing` priced each place's lines, while the deal's total and bundles count every line, and free units go where the lines that earned them went (`api/src/modules/pricing/deals.ts`, `repriceDeal`). Always on, where the old plugin asked per stage
- [ ] `dealsProductsDefaultFilter` (a member's default product segment, applied to core's product lists) → **gap**: core's lists can't take a plugin's default; sales' own line picker (`dealLines.products`) could default to a member's shared product view

## pos

### Tables

- [x] `sales_pos` from collection `pos` (46 fields, draft `salesPos` in migration/schema-draft.ts) `sales_api/src/modules/pos/db/definitions/pos.ts:15`
- [x] `sales_product_groups` from collection `product_groups` (10 fields, draft `salesProductGroups` in migration/schema-draft.ts) `sales_api/src/modules/pos/db/definitions/pos.ts:118`
- [x] `sales_pos_orders` from collection `pos_orders` (44 fields, draft `salesPosOrders` in migration/schema-draft.ts) `sales_api/src/modules/pos/db/definitions/orders.ts:89`
- [x] `sales_pos_slots` from collection `pos_slots` (5 fields, draft `salesPosSlots` in migration/schema-draft.ts) `sales_api/src/modules/pos/db/definitions/pos.ts:147`
- [x] `sales_pos_covers` from collection `pos_covers` (13 fields, draft `salesPosCovers` in migration/schema-draft.ts) `sales_api/src/modules/pos/db/definitions/covers.ts:31`

### Procedures

- [x] mutation `posCoversEdit` → procedure `pos.posCoversEdit` (returns `PosCover`) `sales_api/src/modules/pos/graphql/schemas/covers.ts:59` → `posCovers.update`
- [x] mutation `posCoversRemove` → procedure `pos.posCoversRemove` (returns `JSON`) `sales_api/src/modules/pos/graphql/schemas/covers.ts:59` → `posCovers.remove`, which sends the cover back to its till as the old one unpublished it: kept in `sales_pos_cover_reopenings` until the POS hub has opened it again (`/pos-client/covers/reopened`)
- [x] query `posCovers` → procedure `pos.posCovers` (returns `[PosCover]`) `sales_api/src/modules/pos/graphql/schemas/covers.ts:64` → `posCovers.list`
- [x] query `posCoversCount` → procedure `pos.posCoversCount` (returns `Int`) `sales_api/src/modules/pos/graphql/schemas/covers.ts:64` → `posCovers.list` pages by cursor
- [x] query `posCoverDetail` → procedure `pos.posCoverDetail` (returns `PosCover`) `sales_api/src/modules/pos/graphql/schemas/covers.ts:64` → `posCovers.get`
- [x] query `posOrders` → procedure `pos.posOrders` (returns `[PosOrder]`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.list`
- [x] query `posOrdersList` → procedure `pos.posOrdersList` (returns `PosOrderListResponse`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.list`
- [x] query `posOrderDetail` → procedure `pos.posOrderDetail` (returns `PosOrderDetail`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.get`
- [x] query `posOrderLink` → procedure `pos.posOrderLink` (returns `JSON`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → no procedure: the UI links by order id
- [x] query `posProducts` → procedure `pos.posProducts` (returns `PosProducts`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.products`
- [x] query `posOrdersSummary` → procedure `pos.posOrdersSummary` (returns `JSON`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.summary`
- [x] query `posOrdersGroupSummary` → procedure `pos.posOrdersGroupSummary` (returns `JSON`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.summaryByPeriod`
- [x] query `posOrdersTotalCount` → procedure `pos.posOrdersTotalCount` (returns `JSON`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.summary` count
- [x] query `posOrderRecords` → procedure `pos.posOrderRecords` (returns `[PosOrderRecord]`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.lines`
- [x] query `posOrderRecordsCount` → procedure `pos.posOrderRecordsCount` (returns `Int`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.lines` totalCount
- [x] query `posOrderCustomers` → procedure `pos.posOrderCustomers` (returns `[PosOrdersByCustomer]`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.byBuyer`
- [x] query `posOrderCustomersTotalCount` → procedure `pos.posOrderCustomersTotalCount` (returns `Int`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → `posOrders.byBuyer` totalCount
- [x] query `salesPosScoreLogs` → procedure `pos.salesPosScoreLogs` (returns `SalesPosScoreLogList`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → core's loyalty ledger keeps the entries (`loyalty.entries`, per owner)
- [x] query `salesPosScoreLogInsights` → procedure `pos.salesPosScoreLogInsights` (returns `SalesPosScoreLogInsights`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → core's loyalty ledger keeps the entries (`loyalty.entries`, per owner)
- [x] query `salesPosScoreLogTimeline` → procedure `pos.salesPosScoreLogTimeline` (returns `SalesDealScoreLogTimeline`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → core's loyalty ledger keeps the entries (`loyalty.entries`, per owner)
- [ ] query `checkSubscription` → procedure `pos.checkSubscription` (returns `PosOrder`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → **blocked**: `sales_pos_orders` has no subscription id or status (old `subscriptionInfo`); needs a migration
- [ ] query `posOrderBySubscriptions` → procedure `pos.posOrderBySubscriptions` (returns `[PosOrdersBySubs]`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → **blocked**: `sales_pos_orders` has no subscription id or status (old `subscriptionInfo`); needs a migration
- [ ] query `posOrderBySubscriptionsTotalCount` → procedure `pos.posOrderBySubscriptionsTotalCount` (returns `Int`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:214` → **blocked**: `sales_pos_orders` has no subscription id or status (old `subscriptionInfo`); needs a migration
- [x] mutation `posOrderChangePayments` → procedure `pos.posOrderChangePayments` (returns `PosOrder`) `sales_api/src/modules/pos/graphql/schemas/orders.ts:235` → `posOrders.changePayments`
- [x] query `posList` → procedure `pos.posList` (returns `[Pos]`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:115` → `pos.list`
- [x] query `posDetail` → procedure `pos.posDetail` (returns `Pos`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:115` → `pos.get`
- [x] query `posEnv` → procedure `pos.posEnv` (returns `JSON`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:115` → no procedure: every POS client syncs over /pos-client, there is no offline mode switch
- [x] query `productGroups` → procedure `pos.productGroups` (returns `[ProductGroups]`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:115` → `pos.get`
- [x] query `posSlots` → procedure `pos.posSlots` (returns `[PosSlot]`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:115` → `pos.get`
- [x] query `ecommerceGetBranches` → procedure `pos.ecommerceGetBranches` (returns `[JSON]`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:115` (from the copy of core's branches)
- [x] mutation `posAdd` → procedure `pos.posAdd` (returns `Pos`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:124` → `pos.create`
- [x] mutation `posEdit` → procedure `pos.posEdit` (returns `Pos`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:124` → `pos.update`
- [x] mutation `posRemove` → procedure `pos.posRemove` (returns `JSON`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:124` → `pos.remove`
- [x] mutation `productGroupsBulkInsert` → procedure `pos.productGroupsBulkInsert` (returns `[ProductGroups]`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:124` → `pos.setProductGroups`
- [x] mutation `posSlotBulkUpdate` → procedure `pos.posSlotBulkUpdate` (returns `[PosSlot]`) `sales_api/src/modules/pos/graphql/schemas/pos.ts:124` → `pos.setSlots`

### Pages

- [x] `/sales/pos/*` (PosMain) `sales_ui/src/modules/Main.tsx:43` → `/sales/pos/:posId/orders` and `/covers`, each POS listed in the sidebar
- [x] `/sales/` (PosMain) `sales_ui/src/modules/pos/Main.tsx:83` → `/sales/deals`, the plugin's home; each POS and its pages are in the sidebar
- [x] `/sales/loyalty` (PosLoyaltyPointsMain) `sales_ui/src/modules/pos/Main.tsx:84` → core's Points tab on customers and companies
- [x] `/sales/orders/:orderId` (PosOrderDetail) `sales_ui/src/modules/pos/Main.tsx:85` → redirects to `/sales/pos/order/:id`, the order's record page
- [x] `/sales/covers/:coverId` (PosCoverDetail) `sales_ui/src/modules/pos/Main.tsx:86` → redirects to `/sales/pos/cover/:id`, the cover's record page
- [x] `/sales/:posId/orders/:orderId` (PosOrderDetail) `sales_ui/src/modules/pos/Main.tsx:88` → the order sheet, `?order=<id>`, with change payments
- [x] `/sales/:posId/covers/:coverId` (PosCoverDetail) `sales_ui/src/modules/pos/Main.tsx:90` → the cover sheet, `?cover=<id>`, with note and delete
- [x] `/sales/:posId/by-items` (PosByItemsMain) `sales_ui/src/modules/pos/Main.tsx:91` → `/sales/pos/:posId/products`: quantity per product and hour band, amount; the search finds a product by name or code
- [x] `/sales/:posId/items` (PosItemsMain) `sales_ui/src/modules/pos/Main.tsx:92` → `/sales/pos/:posId/lines`: each sold line with its order, which opens in core's panel
- [x] `/sales/:posId/summary` (PosSummaryMain) `sales_ui/src/modules/pos/Main.tsx:93` → `/sales/pos/:posId/summary`: paid orders per day or hour (Display menu), a column per payment type, totals under the table
- [x] `/sales/:posId/orders-by-customer` (PosOrdersByCustomerMain) `sales_ui/src/modules/pos/Main.tsx:94` → `/sales/pos/:posId/buyers`: orders and total per customer, company or team member
- [ ] `/sales/:posId/orders-by-subscription` (PosOrdersBySubsMain) `sales_ui/src/modules/pos/Main.tsx:98` → **blocked**: `sales_pos_orders` has no subscription id or status (old `subscriptionInfo`); needs a migration
- [x] `/sales/pos` (PosSettingsPage) `sales_ui/src/pages/SalesSettingsIndexPage.tsx:48` → `/sales/settings/pos`
- [x] `/sales/pos/:id` (PosEditPage) `sales_ui/src/pages/SalesSettingsIndexPage.tsx:49` → `/sales/settings/pos/:posId`: settings and payments, menu groups, tables, client token

### Core calls

- [x] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/pos.ts:9` → the API returns ids; the UI reads them through the contract
- [x] core `branches.findOne` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/pos.ts:23`
- [x] core `departments.findOne` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/pos.ts:39`
- [x] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posCover.ts:11` → the API returns ids; the UI reads them through the contract
- [x] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posCover.ts:25` → the API returns ids; the UI reads them through the contract
- [x] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posCover.ts:39` → the API returns ids; the UI reads them through the contract
- [x] ebarimt `putresponses.find` → plugin-owned `sales_ebarimt_receipts` (see `## ebarimt`) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrder.ts:11`
- [x] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrder.ts:62` → the API returns ids; the UI reads them through the contract
- [x] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrder.ts:76` → the API returns ids; the UI reads them through the contract
- [x] core `companies.findOne` → sdk `companies.get` (scope customers:read; by id only) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrder.ts:88` → the API returns ids; the UI reads them through the contract
- [x] core `customers.findOne` → sdk `customers.get` (scope customers:read; by id only) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrder.ts:99` → the API returns ids; the UI reads them through the contract
- [x] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrderDetail.ts:10` → the API returns ids; the UI reads them through the contract
- [x] core `companies.findOne` → sdk `companies.get` (scope customers:read; by id only) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrderDetail.ts:31` → the API returns ids; the UI reads them through the contract
- [x] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrderDetail.ts:54` → the API returns ids; the UI reads them through the contract
- [x] core `customers.findOne` → sdk `customers.get` (scope customers:read; by id only) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrderDetail.ts:78` → the API returns ids; the UI reads them through the contract
- [ ] coreintegration `putresponses.find` → **gap**: plugins cannot call coreintegration; listen to its events instead `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrderDetail.ts:105`
- [x] sales `deal.findOne` → plugin-owned `a direct function call` `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrderDetail.ts:125` → the order returns `dealId`
- [x] sales `deal.getLink` → plugin-owned `a direct function call` `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrderDetail.ts:140` → the UI links by `dealId`
- [x] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrdersByCustomer.ts:7` → the API returns ids; the UI reads them through the contract
- [x] core `companies.findOne` → sdk `companies.get` (scope customers:read; by id only) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrdersByCustomer.ts:18` → the API returns ids; the UI reads them through the contract
- [x] core `customers.findOne` → sdk `customers.get` (scope customers:read; by id only) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrdersByCustomer.ts:29` → the API returns ids; the UI reads them through the contract
- [ ] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrdersBySubs.ts:11`
- [ ] core `companies.findOne` → sdk `companies.get` (scope customers:read; by id only) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrdersBySubs.ts:22`
- [ ] core `customers.findOne` → sdk `customers.get` (scope customers:read; by id only) `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posOrdersBySubs.ts:33`
- [x] core `productCategories.findOne` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/graphql/resolvers/customResolvers/posProduct.ts:9` → `posOrders.products` returns core `categoryId`
- [x] core `branches.find` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:214`
- [x] core `departments.find` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:230`
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:246` → order lines keep the product name when sold
- [x] core `productCategories.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:262` → `productId` returned; names from core in the UI
- [x] core `customers.find` → contract `customers.list` (member needs contacts.view; no plugin scope lists customers) `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:298` → the API returns ids; the UI reads them through the contract
- [x] core `companies.find` → contract `companies.list` (member needs contacts.view) `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:315` → the API returns ids; the UI reads them through the contract
- [x] core `users.find` → contract `users.list` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:331` → the API returns ids; the UI reads them through the contract
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:570` → order lines keep the product name when sold
- [x] core `productCategories.findOne` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:873` → `products.lookup` and `productCategories.list` (sdk) after the plugin query
- [x] core `productCategories.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:895` → `products.lookup` and `productCategories.list` (sdk) after the plugin query
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/graphql/resolvers/queries/orders.ts:932` → `products.lookup` and `productCategories.list` (sdk) after the plugin query
- [ ] payment `payment.getOrCreateInvoiceUrl` → **gap**: plugins cannot call payment; listen to its events instead `sales_api/src/modules/pos/meta/automations/resolvers/resolvePosOrderPaymentUrl.ts:108`
- [x] core `users.find` → contract `users.list` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/routes.ts:18` → config sends `adminIds`/`cashierIds`, never password hashes (gap: core gives plugins no team member lookup for the POS client to sign cashiers in)
- [x] core `users.find` → contract `users.list` (member needs team.view; keep user ids on the server) `sales_api/src/modules/pos/routes.ts:35` → config sends `adminIds`/`cashierIds`, never password hashes (gap: core gives plugins no team member lookup for the POS client to sign cashiers in)
- [ ] mongolian `mnConfigs.find` → **gap**: plugins cannot call mongolian; listen to its events instead `sales_api/src/modules/pos/routes.ts:51`
- [ ] mongolian `mnConfigs.find` → **gap**: plugins cannot call mongolian; listen to its events instead `sales_api/src/modules/pos/routes.ts:84`
- [ ] mongolian `mnConfigs.getConfig` → **gap**: plugins cannot call mongolian; listen to its events instead `sales_api/src/modules/pos/routes.ts:133`
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/routes.ts:144` → `/pos-client/config` with `products.list`/`products.lookup` (sdk)
- [x] core `productCategories.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/routes.ts:160` → `/pos-client/config` with `products.list`/`products.lookup` (sdk)
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/routes.ts:239` → `/pos-client/config` with `products.list`/`products.lookup` (sdk)
- [x] core `productConfigs.getConfig` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/routes.ts:306` (gap: core has no product similarity groups)
- [x] core `config.getConfig` → plugin-owned `sales_settings` (country and currency: organizations.current (sdk)) `sales_api/src/modules/pos/utils.ts:22` → `organizations.current` currency
- [x] core `productCategories.withChilds` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/utils.ts:34` → `productCategories.list` (sdk)
- [x] core `tag.findWithChild` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/utils.ts:49` → product groups pick by category and product only (gap: core products have no tags)
- [x] core `branches.find` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/pos/utils.ts:104`
- [x] loyalty `score.spend` `sales_api/src/modules/pos/utils.ts:175` → in sales: a paid push takes the point payment types' points in core from a job, and `posOrders.changePayments` before it commits (core's `loyalty.spend` and `loyalty.reverse` under keys numbered per order, within the payment type's least balance and share; a repeat moves the difference). A paid push whose points core refuses (another till spent them first, or they expired) stays paid, and the refusal goes on the order's timeline and the buyer's
- [x] loyalty `score.earn` `sales_api/src/modules/pos/utils.ts:217` → in sales: a paid push earns the POS's `earnCampaignId` in core from a job (`api/src/modules/loyalty/scores/restate.ts`)
- [x] loyalty `score.applyPurchaseTier` `sales_api/src/modules/pos/utils.ts:242` → in sales: the POS's `earnTier` and deal tier rules pick the tier by amount (`tierForPurchase`) and set it with core's `loyalty.setTier`
- [x] loyalty `score.refund` `sales_api/src/modules/pos/utils.ts:274` → in sales: a returned order's restate takes back in core what it earned and paid (`restate`)
- [x] loyalty `voucher.returnTarget` `sales_api/src/modules/pos/utils.ts:303` → in sales: a returned order gives its vouchers back (`syncOrderVouchers`, `returnTarget`)
- [x] loyalty `loyalty.confirmLoyalties` `sales_api/src/modules/pos/utils.ts:330` → in sales: a paid push redeems the order's coupon (`redeemPosCoupon`) and its vouchers (`syncOrderVouchers`, `redeemTarget`)
- [ ] core `<moduleTxt>.updateOne` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/utils.ts:404`
- [x] sales `deal.updateOne` → plugin-owned `a direct function call` `sales_api/src/modules/pos/utils.ts:482` → not needed: a paid order's lines can't change, so its deal is made once
- [x] sales `deal.subscriptionWrapper` → plugin-owned `a direct function call` `sales_api/src/modules/pos/utils.ts:495` → `insertDeal` publishes `sales.deal.created`
- [x] sales `deal.create` → plugin-owned `a direct function call` `sales_api/src/modules/pos/utils.ts:508` → in sales: a delivery order once done becomes a deal in the POS's `deliveryConfig` stage, once (`deliveryDealId`, `api/src/modules/pos/client/deals.ts`); a paid order becomes one in its `cardsConfig` stage (`dealId`), with its lines at its prices, buyer and payments
- [x] sales `deal.subscriptionWrapper` → plugin-owned `a direct function call` `sales_api/src/modules/pos/utils.ts:535` → `insertDeal` publishes `sales.deal.created`
- [x] mongolian `putResponses.syncPutResponses` → plugin-owned `modules/ebarimt` (see `## ebarimt`) `sales_api/src/modules/pos/utils.ts:778`
- [x] mongolian `putResponses.find` → plugin-owned `modules/ebarimt` (see `## ebarimt`) `sales_api/src/modules/pos/utils.ts:890`
- [x] mongolian `productRules.find` → plugin-owned `modules/ebarimt` (see `## ebarimt`) `sales_api/src/modules/pos/utils.ts:998`
- [x] mongolian `productRules.find` → plugin-owned `modules/ebarimt` (see `## ebarimt`) `sales_api/src/modules/pos/utils.ts:1011`
- [x] mongolian `putResponses.find` → plugin-owned `modules/ebarimt` (see `## ebarimt`) `sales_api/src/modules/pos/utils/cancelOrder.ts:27`
- [x] loyalty `score.refund` `sales_api/src/modules/pos/utils/cancelOrder.ts:57` → not needed: only unpaid orders are cancelled, and an unpaid order holds no points
- [x] loyalty `pricing.checkPricing` → POS client `POST /pos-client/pricing`; POS base plans baked in at sync (`api/src/modules/pricing/pos.ts`) `sales_api/src/modules/pos/utils/getProductPricing.ts:21`
- [x] core `productCategories.withChilds` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/utils/productGroupFilter.ts:9` → `productCategories.list` (sdk)
- [x] core `tags.findWithChild` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/pos/utils/productGroupFilter.ts:25` → product groups pick by category and product only (gap: core products have no tags)

### Events

- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/pos/db/models/Orders.ts:65` → `sales.pos_order.created`/`paid` events; payment changes audited
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/pos/db/models/Orders.ts:72` → `sales.pos_order.created`/`paid` events; payment changes audited
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/pos/db/models/Orders.ts:124` → `sales.pos_order.created`/`paid` events; payment changes audited
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/pos/db/models/Pos.ts:60` → `audit` pos.created/updated/removed
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/pos/db/models/Pos.ts:87` → `audit` pos.created/updated/removed
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/pos/db/models/Pos.ts:110` → `audit` pos.created/updated/removed
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/pos/db/models/Pos.ts:116` → `audit` pos.created/updated/removed
- [x] `sendAutomationTrigger` → sdk `core_publish_event() in the same transaction` (declare the type in manifest.events; automations start from events) `sales_api/src/modules/pos/utils.ts:795` → `sales.pos_order.paid` (manifest event)

## papa

Papa Logistic delivery, from erxes/erxes `main` after PR #10456 (`sales_api/src/modules/pos/papa`, `sales_ui/src/modules/pos/papa`). Not in `migration/inventory.json` yet: it came after f83fdc6069.

- [x] `PapaConfigs` (client id, secret, staff, callback) → `sales_papa_settings`, one row per organisation; the organisation picks Papa's live or test API (`PAPA_LIVE_URL`, `PAPA_TEST_URL`), so the secret only goes where the operator set
- [x] `posOrder.papaDelivery`, `papaDeal`, `papaAutoSend` → `sales_papa_deliveries`, one flat row per order (driver, car, codes, deal step, automatic send)
- [x] `pos.deliveryConfig.papa` → `deliveryConfig.papa` (`PapaConfig`): pick-up address, category, condition, size, vehicle groups, automatic send, a stage per step
- [x] `posOrderPapaQuote`, `posOrderPapaSend` (receiver name, phone, note, receiver pays), `posOrderPapaRefresh`, `posOrderPapaCancel` (reason), `posOrderPapaMarkDelivered`, `posOrderPapaPay`, `posOrderPapaPhotoProof`, `posOrderPapaApprovePhoto` → `papa.quote`, `papa.send`, `papa.refresh`, `papa.cancel`, `papa.markDelivered`, `papa.pay`, `papa.photo`, `papa.approvePhoto`
- [x] `salesPapaConfig`, `salesPapaConfigSave`, `salesPapaReferences`, `salesPapaAddresses`, `salesPapaAddressCreate`, `salesPapaWallet` → `papa.account`, `papa.saveAccount`, `papa.choices`, `papa.addresses`, `papa.addAddress`, `papa.wallet`
- [x] `salesPapaDeliveryReport` → `papa.report`, by day or month in `TIMEZONE`, amounts in minor units
- [x] the delivery deal moves through the POS's stages for sent, in transit, delivered, cancelled and failed, forward only per Papa order → `modules/papa/deal.ts`; the deal is made when Papa first holds the delivery (`makeDeliveryDeal`), and the till's done push makes no second one
- [x] automatic send of a paid delivery order → the push queues `papa.send` in its transaction (`modules/papa/autoSend.ts`); an order without an address, pin or phone is skipped and says which
- [x] a send whose answer was lost looks the Papa order up by the order's id before it makes another
- [ ] Papa's status callback (`/papa-callback/:secret`) → **gap**: plugins have no public route, since core can't tell a public request's organisation; the `papa.refresh` job asks Papa every two minutes meanwhile
- [x] pages: the order's Delivery tab (`modules/papa/DeliveryTab.tsx`), the POS's Papa card on its Deals tab, Settings › Papa delivery, and the POS's Papa deliveries report
- [x] DTS's asks beyond 3.x: `papa.list`, each delivery sent, newest first, with the buyer's delivery fee (the order's lines of the POS's delivery product) and `papa.report`'s `buyerFees`; staff fix the address or move the pin on a map before pricing, and the order keeps it; the Delivery tab shows the order's goods and payment and whether Papa took its fee

## sales

### Tables

- [x] `sales_boards` from collection `sales_boards` (7 fields, draft `salesBoards` in migration/schema-draft.ts) `sales_api/src/modules/sales/db/definitions/boards.ts:5` → `sales_boards`
- [x] `sales_pipelines` from collection `sales_pipelines` (37 fields, draft `salesPipelines` in migration/schema-draft.ts) `sales_api/src/modules/sales/db/definitions/pipelines.ts:9` → `sales_pipelines`
- [x] `sales_stages` from collection `sales_stages` (18 fields, draft `salesStages` in migration/schema-draft.ts) `sales_api/src/modules/sales/db/definitions/stages.ts:5` → `sales_stages`
- [x] `sales_deals` from collection `deals` (43 fields, draft `salesDeals` in migration/schema-draft.ts) `sales_api/src/modules/sales/db/definitions/deals.ts:114` → `sales_deals`
- [x] `sales_checklists` from collection `sales_checklists` (6 fields, draft `salesChecklists` in migration/schema-draft.ts) `sales_api/src/modules/sales/db/definitions/checklists.ts:4` → `sales_checklists`
- [x] `sales_checklist_items` from collection `sales_checklist_items` (6 fields, draft `salesChecklistItems` in migration/schema-draft.ts) `sales_api/src/modules/sales/db/definitions/checklists.ts:27` → `sales_checklist_items`
- [x] `sales_pipeline_labels` from collection `sales_pipeline_labels` (5 fields, draft `salesPipelineLabels` in migration/schema-draft.ts) `sales_api/src/modules/sales/db/definitions/labels.ts:4` → `sales_labels`
- [x] `sales_loyalty_rules` from collection `sales_loyalty_rules` (9 fields, draft `salesLoyaltyRules` in migration/schema-draft.ts) `sales_api/src/modules/sales/db/definitions/loyaltyRules.ts:14` → `sales_loyalty_deal_rules` (`campaignId`)
- [x] `sales_loyalty_tier_rules` from collection `sales_loyalty_tier_rules` (10 fields, draft `salesLoyaltyTierRules` in migration/schema-draft.ts) `sales_api/src/modules/sales/db/definitions/loyaltyRules.ts:44` → `sales_loyalty_deal_rules` (`programId` with `bands`)

### Procedures

- [x] query `salesBoards` → procedure `sales.salesBoards` (returns `[SalesBoard]`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40` → `boards.list`
- [ ] query `salesBoardArchivePreview` → procedure `sales.salesBoardArchivePreview` (returns `SalesBoardArchivePreview!`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40`
- [ ] query `cpSalesBoards` → procedure `sales.cpSalesBoards` (returns `[SalesBoard]`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40`
- [x] query `salesBoardCounts` → procedure `sales.salesBoardCounts` (returns `[SalesBoardCount]`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40` → `boards.counts`
- [x] query `salesBoardGetLast` → procedure `sales.salesBoardGetLast` (returns `SalesBoard`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40` → `/sales/deals` opens the first pipeline
- [x] query `salesBoardDetail` → procedure `sales.salesBoardDetail` (returns `SalesBoard`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40` → `boards.list` (with its pipelines)
- [ ] query `cpSalesBoardDetail` → procedure `sales.cpSalesBoardDetail` (returns `SalesBoard`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40`
- [ ] query `salesItemsCountByAssignedUser` → procedure `sales.salesItemsCountByAssignedUser` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40`
- [ ] query `salesCardsFields` → procedure `sales.salesCardsFields` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40`
- [ ] query `salesBoardContentTypeDetail` → procedure `sales.salesBoardContentTypeDetail` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40`
- [x] query `salesBoardLogs` → procedure `sales.salesBoardLogs` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40` → core’s Activity tab (`manifest.timelines`)
- [ ] query `salesCheckFreeTimes` → procedure `sales.salesCheckFreeTimes` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40`
- [ ] query `cpSalesCheckFreeTimes` → procedure `sales.cpSalesCheckFreeTimes` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/board.ts:40`
- [x] mutation `salesBoardsAdd` → procedure `sales.salesBoardsAdd` (returns `SalesBoard`) `sales_api/src/modules/sales/graphql/schemas/board.ts:60` → `boards.create`
- [x] mutation `salesBoardsEdit` → procedure `sales.salesBoardsEdit` (returns `SalesBoard`) `sales_api/src/modules/sales/graphql/schemas/board.ts:60` → `boards.update`
- [x] mutation `salesBoardsRemove` → procedure `sales.salesBoardsRemove` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/board.ts:60` → `boards.remove`
- [x] mutation `salesBoardsArchive` → procedure `sales.salesBoardsArchive` (returns `SalesBoard!`) `sales_api/src/modules/sales/graphql/schemas/board.ts:60` → `boards.archive`
- [x] mutation `salesBoardsUnarchive` → procedure `sales.salesBoardsUnarchive` (returns `SalesBoard!`) `sales_api/src/modules/sales/graphql/schemas/board.ts:60` → `boards.restore`
- [x] mutation `salesBoardItemUpdateTimeTracking` → procedure `sales.salesBoardItemUpdateTimeTracking` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/board.ts:60` → `deals.trackTime` (start, pause, stop, complete, or a corrected total), on the database clock
- [x] mutation `salesBoardItemsSaveForGanttTimeline` → procedure `sales.salesBoardItemsSaveForGanttTimeline` (returns `String`) `sales_api/src/modules/sales/graphql/schemas/board.ts:60` → `deals.timeline` and `deals.saveTimeline`: the deals page’s Timeline display
- [x] query `salesChecklists` → procedure `sales.salesChecklists` (returns `[SalesChecklist]`) `sales_api/src/modules/sales/graphql/schemas/checklist.ts:23` → `checklists.list`
- [x] query `salesChecklistDetail` → procedure `sales.salesChecklistDetail` (returns `SalesChecklist`) `sales_api/src/modules/sales/graphql/schemas/checklist.ts:23` → `checklists.list`
- [x] mutation `salesChecklistsAdd` → procedure `sales.salesChecklistsAdd` (returns `SalesChecklist`) `sales_api/src/modules/sales/graphql/schemas/checklist.ts:28` → `checklists.create`
- [x] mutation `salesChecklistsEdit` → procedure `sales.salesChecklistsEdit` (returns `SalesChecklist`) `sales_api/src/modules/sales/graphql/schemas/checklist.ts:28` → `checklists.rename`
- [x] mutation `salesChecklistsRemove` → procedure `sales.salesChecklistsRemove` (returns `SalesChecklist`) `sales_api/src/modules/sales/graphql/schemas/checklist.ts:28` → `checklists.remove`
- [x] mutation `salesChecklistItemsOrder` → procedure `sales.salesChecklistItemsOrder` (returns `SalesChecklistItem`) `sales_api/src/modules/sales/graphql/schemas/checklist.ts:28` → `checklists.reorderItems`
- [x] mutation `salesChecklistItemsAdd` → procedure `sales.salesChecklistItemsAdd` (returns `SalesChecklistItem`) `sales_api/src/modules/sales/graphql/schemas/checklist.ts:28` → `checklists.addItems`
- [x] mutation `salesChecklistItemsEdit` → procedure `sales.salesChecklistItemsEdit` (returns `SalesChecklistItem`) `sales_api/src/modules/sales/graphql/schemas/checklist.ts:28` → `checklists.updateItem`
- [x] mutation `salesChecklistItemsRemove` → procedure `sales.salesChecklistItemsRemove` (returns `SalesChecklistItem`) `sales_api/src/modules/sales/graphql/schemas/checklist.ts:28` → `checklists.removeItem`
- [x] query `checkDiscount` → procedure `sales.checkDiscount` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301` → not ported: loyalty is out of this plugin’s scope
- [x] query `deals` → procedure `sales.deals` (returns `DealsListResponse`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301` → `deals.list`
- [x] query `dealDetail` → procedure `sales.dealDetail` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301` → `deals.get`
- [ ] query `dealLink` → procedure `sales.dealLink` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301`
- [ ] query `dealsTotalCount` → procedure `sales.dealsTotalCount` (returns `Int`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301`
- [x] query `salesDealScoreLogs` → procedure `sales.salesDealScoreLogs` (returns `SalesDealScoreLogList`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301` → core's loyalty programmes keep the entries (`loyalty.entries`), on each customer's and company's Points tab; a deal stands on its Loyalty tab (`loyaltyPoints.ofDeal`)
- [x] query `salesDealScoreLogInsights` → procedure `sales.salesDealScoreLogInsights` (returns `SalesDealScoreLogInsights`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301` → core's loyalty programmes keep the entries (`loyalty.entries`), on each customer's and company's Points tab; a deal stands on its Loyalty tab (`loyaltyPoints.ofDeal`)
- [x] query `salesDealScoreLogTimeline` → procedure `sales.salesDealScoreLogTimeline` (returns `SalesDealScoreLogTimeline`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301` → core's loyalty programmes keep the entries (`loyalty.entries`), on each customer's and company's Points tab; a deal stands on its Loyalty tab (`loyaltyPoints.ofDeal`)
- [x] query `dealsTotalAmounts` → procedure `sales.dealsTotalAmounts` (returns `[SalesTotalForType]`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301` → `deals.totals`
- [x] query `archivedDeals` → procedure `sales.archivedDeals` (returns `DealsListResponse`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301` → `deals.list` with `archived: true`
- [ ] query `archivedDealsCount` → procedure `sales.archivedDealsCount` (returns `Int`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301`
- [ ] query `cpDeals` → procedure `sales.cpDeals` (returns `DealsListResponse`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301`
- [ ] query `cpDealDetail` → procedure `sales.cpDealDetail` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:301`
- [x] mutation `dealsAdd` → procedure `sales.dealsAdd` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `deals.create`
- [x] mutation `dealsEdit` → procedure `sales.dealsEdit` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `deals.update`
- [x] mutation `dealsChange` → procedure `sales.dealsChange` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `deals.move`
- [x] mutation `dealsRemove` → procedure `sales.dealsRemove` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `deals.remove`
- [x] mutation `dealsWatch` → procedure `sales.dealsWatch` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `deals.watch`
- [x] mutation `dealsCopy` → procedure `sales.dealsCopy` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `deals.copy`
- [x] mutation `dealsArchive` → procedure `sales.dealsArchive` (returns `String`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `deals.archive` and `deals.archiveStage`
- [x] mutation `dealsCreateProductsData` → procedure `sales.dealsCreateProductsData` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `dealLines.add`
- [x] mutation `dealsEditProductData` → procedure `sales.dealsEditProductData` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `dealLines.update`
- [x] mutation `dealsDeleteProductData` → procedure `sales.dealsDeleteProductData` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349` → `dealLines.remove`
- [ ] mutation `cpDealsAdd` → procedure `sales.cpDealsAdd` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349`
- [ ] mutation `cpDealsEdit` → procedure `sales.cpDealsEdit` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349`
- [ ] mutation `cpDealsChange` → procedure `sales.cpDealsChange` (returns `Deal`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349`
- [ ] mutation `cpDealsCreateProductsData` → procedure `sales.cpDealsCreateProductsData` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349`
- [ ] mutation `cpDealsEditProductData` → procedure `sales.cpDealsEditProductData` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/deal.ts:349`
- [x] query `salesPipelineLabels` → procedure `sales.salesPipelineLabels` (returns `[SalesPipelineLabel]`) `sales_api/src/modules/sales/graphql/schemas/label.ts:12` → `labels.list`
- [x] query `salesPipelineLabelDetail` → procedure `sales.salesPipelineLabelDetail` (returns `SalesPipelineLabel`) `sales_api/src/modules/sales/graphql/schemas/label.ts:12` → `labels.list`
- [ ] query `cpSalesPipelineLabels` → procedure `sales.cpSalesPipelineLabels` (returns `[SalesPipelineLabel]`) `sales_api/src/modules/sales/graphql/schemas/label.ts:12`
- [x] mutation `salesPipelineLabelsAdd` → procedure `sales.salesPipelineLabelsAdd` (returns `SalesPipelineLabel`) `sales_api/src/modules/sales/graphql/schemas/label.ts:25` → `labels.create`
- [x] mutation `salesPipelineLabelsEdit` → procedure `sales.salesPipelineLabelsEdit` (returns `SalesPipelineLabel`) `sales_api/src/modules/sales/graphql/schemas/label.ts:25` → `labels.update`
- [x] mutation `salesPipelineLabelsRemove` → procedure `sales.salesPipelineLabelsRemove` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/label.ts:25` → `labels.remove`
- [x] mutation `salesPipelineLabelsLabel` → procedure `sales.salesPipelineLabelsLabel` (returns `String`) `sales_api/src/modules/sales/graphql/schemas/label.ts:25` → `deals.update` with `labelIds`
- [ ] mutation `cpSalesPipelineLabelsAdd` → procedure `sales.cpSalesPipelineLabelsAdd` (returns `SalesPipelineLabel`) `sales_api/src/modules/sales/graphql/schemas/label.ts:25`
- [x] query `salesLoyaltyRules` → procedure `sales.salesLoyaltyRules` (returns `[SalesLoyaltyRule]`) `sales_api/src/modules/sales/graphql/schemas/loyaltyRule.ts:76` → `loyaltyDealRules.list`
- [x] query `salesLoyaltyTierRules` → procedure `sales.salesLoyaltyTierRules` (returns `[SalesLoyaltyTierRule]`) `sales_api/src/modules/sales/graphql/schemas/loyaltyRule.ts:76` → `loyaltyDealRules.list`
- [x] mutation `salesLoyaltyRulesSave` → procedure `sales.salesLoyaltyRulesSave` (returns `[SalesLoyaltyRule]`) `sales_api/src/modules/sales/graphql/schemas/loyaltyRule.ts:81` → `loyaltyDealRules.save`
- [x] mutation `salesLoyaltyTierRulesSave` → procedure `sales.salesLoyaltyTierRulesSave` (returns `[SalesLoyaltyTierRule]`) `sales_api/src/modules/sales/graphql/schemas/loyaltyRule.ts:81` → `loyaltyDealRules.save`
- [x] query `salesPipelines` → procedure `sales.salesPipelines` (returns `SalesPipelinesListResponse`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:71` → `pipelines.list`
- [x] query `salesPipelineDetail` → procedure `sales.salesPipelineDetail` (returns `SalesPipeline`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:71` → `pipelines.get`
- [ ] query `salesPipelineAssignedUsers` → procedure `sales.salesPipelineAssignedUsers` (returns `[User]`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:71`
- [ ] query `salesPipelineStateCount` → procedure `sales.salesPipelineStateCount` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:71`
- [ ] query `cpSalesPipelines` → procedure `sales.cpSalesPipelines` (returns `SalesPipelinesListResponse`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:71`
- [x] mutation `salesPipelinesAdd` → procedure `sales.salesPipelinesAdd` (returns `SalesPipeline`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:112` → `pipelines.create`
- [x] mutation `salesPipelinesEdit` → procedure `sales.salesPipelinesEdit` (returns `SalesPipeline`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:112` → `pipelines.update`
- [x] mutation `salesPipelinesUpdateOrder` → procedure `sales.salesPipelinesUpdateOrder` (returns `[SalesPipeline]`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:112` → `pipelines.reorder`
- [x] mutation `salesPipelinesWatch` → procedure `sales.salesPipelinesWatch` (returns `SalesPipeline`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:112` → `pipelines.watch`
- [x] mutation `salesPipelinesRemove` → procedure `sales.salesPipelinesRemove` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:112` → `pipelines.remove`
- [x] mutation `salesPipelinesArchive` → procedure `sales.salesPipelinesArchive` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:112` → `pipelines.archive`
- [x] mutation `salesPipelinesCopied` → procedure `sales.salesPipelinesCopied` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/pipeline.ts:112` → `pipelines.copy`
- [x] query `salesStages` → procedure `sales.salesStages` (returns `[SalesStage]`) `sales_api/src/modules/sales/graphql/schemas/stage.ts:74` → `stages.list`
- [x] query `salesStageDetail` → procedure `sales.salesStageDetail` (returns `SalesStage`) `sales_api/src/modules/sales/graphql/schemas/stage.ts:74` → `stages.list`
- [x] query `salesArchivedStages` → procedure `sales.salesArchivedStages` (returns `[SalesStage]`) `sales_api/src/modules/sales/graphql/schemas/stage.ts:74` → `stages.list` with `archived: true`
- [ ] query `salesArchivedStagesCount` → procedure `sales.salesArchivedStagesCount` (returns `Int`) `sales_api/src/modules/sales/graphql/schemas/stage.ts:74`
- [ ] query `cpSalesStages` → procedure `sales.cpSalesStages` (returns `[SalesStage]`) `sales_api/src/modules/sales/graphql/schemas/stage.ts:74`
- [x] mutation `salesStagesUpdateOrder` → procedure `sales.salesStagesUpdateOrder` (returns `[SalesStage]`) `sales_api/src/modules/sales/graphql/schemas/stage.ts:95` → `stages.reorder`
- [x] mutation `salesStagesRemove` → procedure `sales.salesStagesRemove` (returns `JSON`) `sales_api/src/modules/sales/graphql/schemas/stage.ts:95` → `stages.remove`
- [x] mutation `salesStagesEdit` → procedure `sales.salesStagesEdit` (returns `SalesStage`) `sales_api/src/modules/sales/graphql/schemas/stage.ts:95` → `stages.update`
- [x] mutation `salesStagesSortItems` → procedure `sales.salesStagesSortItems` (returns `String`) `sales_api/src/modules/sales/graphql/schemas/stage.ts:95` → `stages.sortDeals`

### Pages

- [x] `/sales/settings/*` (SalesSettingsLayout) `sales_ui/src/modules/Main.tsx:59` → `ui/src/modules/settings/SettingsRoutes.tsx`
- [x] `/sales/*` (SalesAppRoutes) `sales_ui/src/modules/Main.tsx:71` → `ui/src/Sales.tsx`

### Core calls

- [ ] core `forms.removeForm` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/db/models/Stages.ts:164`
- [ ] core `users.find` → contract `users.list` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/documents/dealContent.ts:229`
- [ ] core `customers.findActiveCustomers` → **gap**: plugins cannot list or search customers `sales_api/src/modules/sales/documents/dealContent.ts:272`
- [ ] core `companies.findActiveCompanies` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/documents/dealContent.ts:293`
- [ ] core `productCategories.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/documents/dealContent.ts:399`
- [ ] core `tags.find` → plugin-owned `sales_tags` (core's tags are for customers and companies (decision 9)) `sales_api/src/modules/sales/fieldUtils.ts:135`
- [ ] core `segment.findOne` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/fieldUtils.ts:431`
- [ ] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/graphql/resolvers/customResolvers/board.ts:30`
- [x] core `departments.findWithChild` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/sales/graphql/resolvers/customResolvers/board.ts:46`
- [ ] content `portal.portalUserCard` → **gap**: plugins cannot call content; listen to its events instead `sales_api/src/modules/sales/graphql/resolvers/customResolvers/deal.ts:163`
- [ ] core `fieldsGroups.find` → plugin-owned `sales_fields` `sales_api/src/modules/sales/graphql/resolvers/mutations/boards.ts:72`
- [ ] core `fieldsGroups.updateGroup` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/graphql/resolvers/mutations/boards.ts:91`
- [ ] core `fields.validateFieldValues` → plugin-owned `zod in the procedure input` `sales_api/src/modules/sales/graphql/resolvers/mutations/clientPortal.ts:35`
- [x] loyalty `loyalty.checkLoyalties` `sales_api/src/modules/sales/graphql/resolvers/mutations/loyaltyUtils.ts:39` → in sales: a deal's coupon takes its discount off the lines and is restated as they change (`restateDealCoupon`)
- [x] loyalty `pricing.checkPricing` → **gap**: plugins cannot call loyalty; listen to its events instead `sales_api/src/modules/sales/graphql/resolvers/mutations/loyaltyUtils.ts:125` → pricing plans live in sales: `repriceDeal` restates a deal's plan discounts and bonus lines as its lines change, and a line takes the pipeline base price where the deal is (`withBasePrices`)
- [ ] core `fieldsGroups.find` → plugin-owned `sales_fields` `sales_api/src/modules/sales/graphql/resolvers/mutations/pipelines.ts:115`
- [ ] core `fieldsGroups.updateGroup` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/graphql/resolvers/mutations/pipelines.ts:134`
- [ ] core `fields.validateFieldValues` → plugin-owned `zod in the procedure input` `sales_api/src/modules/sales/graphql/resolvers/mutations/utils.ts:84`
- [ ] core `fields.validateFieldValues` → plugin-owned `zod in the procedure input` `sales_api/src/modules/sales/graphql/resolvers/mutations/utils.ts:275`
- [ ] core `users.find` → contract `users.list` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/graphql/resolvers/queries/boards.ts:224`
- [ ] core `users.find` → contract `users.list` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/graphql/resolvers/queries/boards.ts:312`
- [ ] core `users.find` → contract `users.list` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/graphql/resolvers/queries/boards.ts:327`
- [ ] core `fieldsGroups.find` → plugin-owned `sales_fields` `sales_api/src/modules/sales/graphql/resolvers/queries/boards.ts:353`
- [ ] core `fields.find` → plugin-owned `sales_fields` (core custom fields cover customers, companies and products) `sales_api/src/modules/sales/graphql/resolvers/queries/boards.ts:371`
- [ ] core `tags.findWithChild` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/graphql/resolvers/queries/boards.ts:433`
- [ ] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:74`
- [x] core `departments.findWithChild` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:85`
- [ ] core `users.find` → contract `users.list` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:118`
- [ ] core `customers.findActiveCustomers` → **gap**: plugins cannot list or search customers `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:232`
- [x] core `branches.findWithChild` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:344`
- [x] core `departments.findWithChild` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:362`
- [ ] core `relation.getRelationIds` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:397`
- [ ] content `portal.clientPortalUserCards` → **gap**: plugins cannot call content; listen to its events instead `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:621`
- [ ] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:746`
- [x] loyalty `loyalty.checkLoyalties` `sales_api/src/modules/sales/graphql/resolvers/queries/deals.ts:1172` → in sales: `checkCoupon` checks a deal's coupon (`setDealCoupon`)
- [ ] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/graphql/resolvers/queries/pipelines.ts:100`
- [ ] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/graphql/resolvers/queries/stages.ts:64`
- [ ] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/graphql/resolvers/queries/stages.ts:135`
- [ ] core `users.find` → contract `users.list` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/meta/activity-log/common.ts:20`
- [ ] core `tags.find` → plugin-owned `sales_tags` (core's tags are for customers and companies (decision 9)) `sales_api/src/modules/sales/meta/activity-log/resolvers.ts:101`
- [ ] core `tags.find` → plugin-owned `sales_tags` (core's tags are for customers and companies (decision 9)) `sales_api/src/modules/sales/meta/activity-log/resolvers.ts:112`
- [x] core `branches.find` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/sales/meta/activity-log/resolvers.ts:141`
- [x] core `branches.find` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/sales/meta/activity-log/resolvers.ts:152`
- [x] core `departments.find` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/sales/meta/activity-log/resolvers.ts:184`
- [x] core `departments.find` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/sales/meta/activity-log/resolvers.ts:195`
- [ ] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/meta/automations/constants.ts:109`
- [ ] core `fields.find` → plugin-owned `sales_fields` (core custom fields cover customers, companies and products) `sales_api/src/modules/sales/meta/export/getDealExportHeaders.ts:89`
- [ ] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/trpc/deal.ts:76`
- [ ] core `activityLog.deleteActivityLog` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/utils.ts:256`
- [ ] core `relation.cleanRelation` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/utils.ts:267`
- [x] core `departments.findWithChild` → sdk `units.list` (scope `units:read`), read from the copy in `sales_teams` and `sales_team_members` (`api/src/modules/teams/sync.ts`) `sales_api/src/modules/sales/utils.ts:465`
- [ ] core `fields.find` → plugin-owned `sales_fields` (core custom fields cover customers, companies and products) `sales_api/src/modules/sales/utils.ts:557`
- [ ] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/utils.ts:630`
- [ ] core `fields.find` → plugin-owned `sales_fields` (core custom fields cover customers, companies and products) `sales_api/src/modules/sales/utils.ts:648`
- [ ] core `fields.validateFieldValues` → plugin-owned `zod in the procedure input` `sales_api/src/modules/sales/utils.ts:1072`
- [ ] core `automation.count` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/utils/boardArchive.ts:130`
- [x] loyalty `score.<action>` `sales_api/src/modules/sales/utils/dealPoints.ts:257` → in sales: a deal's point payments are taken in core before it commits (`payPointsFirst`), and what it earns in its rules' earning stages and gives back in their refund stages is restated in core from a job (`restate`)
- [x] loyalty `loyalty.confirmLoyalties` `sales_api/src/modules/sales/utils/dealPoints.ts:314` → in sales: a won deal redeems its coupon (`redeemDealCoupon`) and its vouchers (`moveDealVouchers`, `redeemTarget`)
- [x] loyalty `voucher.<action>` `sales_api/src/modules/sales/utils/dealPoints.ts:340` → in sales: `vouchers.setOnDeal` holds the picked voucher for the deal and releases the one it replaces; the customer's bonus vouchers follow the lines by themselves
- [x] loyalty `voucher.releaseTarget` `sales_api/src/modules/sales/utils/dealPoints.ts:408` → in sales: a lost, archived or removed open deal releases its vouchers (`releaseTarget`)
- [x] loyalty `voucher.returnTarget` `sales_api/src/modules/sales/utils/dealPoints.ts:423` → in sales: a won deal moved out of won, or removed, gives its vouchers back (`returnTarget`)
- [x] loyalty `score.timelineByIds` `sales_api/src/modules/sales/utils/dealScoreLogTimeline.ts:133` → core's loyalty ledger keeps the entries (`loyalty.entries`, per owner)
- [ ] core `fields.find` → plugin-owned `sales_fields` (core custom fields cover customers, companies and products) `sales_api/src/modules/sales/utils/pipelineProperties.ts:15`
- [ ] core `users.findOne` → contract `users.get` (member needs team.view; keep user ids on the server) `sales_api/src/modules/sales/utils/pipelineVisibility.ts:37`
- [x] core `configs.getConfig` → plugin-owned `sales_settings` (country and currency: organizations.current (sdk)) `sales_api/src/modules/sales/utils/productCurrency.ts:12` → a deal line takes its product's currency, else the deal's (`lineValues`); lines and payments (`foreignPayments`) in other currencies count in the deal's totals and points at the deal's rate for each (`sales_deal_rates`, from core's exchange rates); receipts and Erkhet count only its own currency
- [x] core `products.find` → **gap**: not in migration/core-map.ts yet `sales_api/src/modules/sales/utils/productUom.ts:38` → not ported: core's products have one `unit` and no sub-units to convert between, so a line keeps its product's unit
- [x] loyalty `score.filterIds` `sales_api/src/modules/sales/utils/scoreLogSums.ts:131` → core's loyalty ledger keeps the entries (`loyalty.entries`, per owner)
- [x] loyalty `score.totalsByIds` `sales_api/src/modules/sales/utils/scoreLogSums.ts:156` → core's loyalty ledger keeps the entries (`loyalty.entries`, per owner)

### Events

- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Boards.ts:86`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Boards.ts:217`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Boards.ts:236`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Boards.ts:261`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Checklists.ts:76`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Checklists.ts:110`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Checklists.ts:136`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Checklists.ts:157`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Checklists.ts:211`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Checklists.ts:244`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Checklists.ts:265`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Checklists.ts:305`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Deals.ts:78`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Deals.ts:119`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Deals.ts:182`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Labels.ts:91`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Labels.ts:127`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Labels.ts:141`
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/LoyaltyRules.ts:54` → `loyalty_deal_rules.saved` audit in `loyaltyDealRules.save`
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/LoyaltyRules.ts:70` → `loyalty_deal_rules.saved` audit in `loyaltyDealRules.save`
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/LoyaltyRules.ts:82` → `loyalty_deal_rules.saved` audit in `loyaltyDealRules.save`
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/LoyaltyTierRules.ts:57` → `loyalty_deal_rules.saved` audit in `loyaltyDealRules.save`
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/LoyaltyTierRules.ts:74` → `loyalty_deal_rules.saved` audit in `loyaltyDealRules.save`
- [x] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/LoyaltyTierRules.ts:86` → `loyalty_deal_rules.saved` audit in `loyaltyDealRules.save`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Pipelines.ts:100`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Pipelines.ts:146`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Pipelines.ts:178`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Pipelines.ts:202`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Stages.ts:82`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Stages.ts:123`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Stages.ts:143`
- [ ] `sendDbEventLog` → sdk `core_record_audit() in the same transaction` (or audit.record (audit:write)) `sales_api/src/modules/sales/db/models/Stages.ts:156`
- [ ] `sendNotifications` → sdk `notifications.create` (scope notifications:write) `sales_api/src/modules/sales/graphql/resolvers/mutations/utils.ts:137`
- [ ] `sendNotifications` → sdk `notifications.create` (scope notifications:write) `sales_api/src/modules/sales/graphql/resolvers/mutations/utils.ts:348`
- [ ] `sendNotification` → sdk `notifications.create` (scope notifications:write; kind in manifest.notificationKinds) `sales_api/src/modules/sales/utils/notifications.ts:102`
- [ ] `sendNotification` → sdk `notifications.create` (scope notifications:write; kind in manifest.notificationKinds) `sales_api/src/modules/sales/utils/notifications.ts:117`
- [ ] `sendNotification` → sdk `notifications.create` (scope notifications:write; kind in manifest.notificationKinds) `sales_api/src/modules/sales/utils/notifications.ts:139`
