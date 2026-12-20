# api

Node 26 runs the TypeScript directly; imports carry `.ts` and `#/` is `src/`.

- `src/main.ts` starts in this order: migrations, `core.registerManifest(manifest)`,
  then the server. Core installs the plugin itself in development
  (`PLUGINS_AUTO_INSTALL`).
- `src/core.ts` holds the core client, the permissions and the event names;
  `src/manifest.ts` the manifest. Every permission, event and kind in the
  manifest starts with `sales.`. A new scope waits for the
  owner's approval, so ask for one only when a procedure needs it.
- `src/server.ts` verifies the session token, or another plugin's call token
  (`verifyPluginCall`, from `core.fetchPlugin`), on `/api/rpc/*` and `/api/v1/*` and hands
  procedures `context.member` (`PluginMember`: `orgId`, `userId`, `can()`,
  `canChange()`). A plugin call's `userId` is `plugin:<name>`: it holds the reads the owner
  approved, sees every pipeline and deal they cover, and `writes`/`callsCore` refuse it.
- `src/orpc.ts`: build every procedure on `reads(...)`, `writes(...)` or
  `callsCore(...)` with `permission('<record>.<verb>')` from `src/core.ts`.
  `callsCore` opens no transaction: call core first, then write in
  `context.inOrg((tx, afterCommit) => ...)`. `writes` gives `context.afterCommit`.
  Both check the permission and run the handler in `withOrg(member.orgId)`, so
  row-level security shows `context.tx` one organisation's rows. Queries carry
  no org filter; only an insert sets `orgId`, from `context.member`.
- Call core (`core.forOrg(orgId)...`) outside `context.tx`; a failed core call
  must not roll back the plugin's own change.
- Tables live in `src/db/schema/<area>.ts` with the helpers in `src/db/columns.ts`.
  Foreign keys are composite `(org_id, x_id)` → `(org_id, id)`, so a row can never
  point at another organisation's (FK checks skip RLS); put the referenced
  table's `<table>_org_id_key` unique index before the FK in the migration.
- Events, notifications and audit go through `src/db/core-functions.ts`
  (`publishEvent`, `publishEvents`, `audit`) inside the transaction. An event
  about a deal, POS order or cash-up names it as `entityType` (`TIMELINES` in
  `src/core.ts`) and `entityId`: that record's Activity tab in core.
- Loyalty points are core's (`core.forOrg(orgId).loyalty`, loyalty lite); sales keeps campaigns,
  rules, vouchers, coupons and assignments, which name core's programmes. What each deal and POS
  order stands at in core is a row of `sales_loyalty_sale_points`: a change queues `queueRestate`
  in its transaction, and `modules/loyalty/scores/restate.ts` keeps the rows and writes core the
  difference under keys numbered per record (`standing.ts`); a payment core refuses there goes on
  the record's timeline (`sales.loyalty.payment_refused`). A save that pays more with points
  ends with `payPointsFirst` and runs in `payingPoints`, so core takes them before it commits.
- Deals take Data Extensions fields: core keeps the fields, `src/fields.ts` declares the
  manifest's `objects` and view (`sales_deal_fields`), and a deal keeps the values in
  `properties` by field id, checked with core's `dataValues.check` (`modules/deals/properties.ts`).
  Core's products, customers and companies carry theirs in `values`, by field key.
- A write a POS till reads (its settings, menu, tables, till passwords, prices) bumps the POS's
  `configRevision` in its transaction (`modules/pos/client/revision.ts`): the hub pulls the config
  again only when that moves. Core sends no event for its eBarimt configs, product rules and
  groups: a till takes their changes with the hourly pull or Sync.
- eBarimt: sales sends its own receipts (a deal's; a till's through its hub) but taxes them as
  core taxes its own: `ebarimt.taxInfo` for the sale's lines, and core's product groups
  (`modules/ebarimt/tax.ts`). The answer stays on the deal or POS order and its lines (`taxInfo`),
  and Erkhet takes each line's tax from it. Core's `ebarimt` skill (erxes repo) says how.
- Stock is core's (`stock` skill). A POS's place is its branch and department, one pair, always
  written whole (`modules/pos/places.ts`): neither is the organisation's only place; once a POS
  that uses stock names one, a POS with neither waits for its own (`needsStockPlace`) and keeps no
  stock in core. POSes may share a place. A POS order is one core stock document, `pos_order` by
  its id (`modules/pos/stock.ts`): its goods (core products of kind `goods`) out of its place once
  paid on a POS that keeps stock (`saveRemainder`), nothing once returned or cancelled; sent whole
  after its push commits, with a `pos.stock` job made in the push's transaction. The order keeps
  the place its goods moved at (`stockBranchId`, `stockDepartmentId`), so a resend never moves
  goods to a POS's new place. A send takes its version before it reads the order, so an old read
  never lands over a newer one; the till's own take tries again newer when it loses. Core's
  refusals no retry changes (`finalCode`) are logged once with the document, not retried. A POS that checks stock has its till call `/pos-client/stock/take` before it closes
  an order, where core takes the goods with `requireStock` (`modules/pos/client/stock.ts`). What
  the till can sell is core's on hand less what is reserved, expired or held, in the product's base
  unit with fractions kept to core's 6 places (`exact`). The
  till reads core's stock unless the POS's Erkhet settings name a stock account and location
  (`countsInErkhet`); then Erkhet counts its sales and core moves none of their goods, so a sale
  counts once. Deals move no stock in core: Erkhet counts the goods of the stages it gets.
- Money is an integer in the currency's smallest unit (`money()`), like core. A deal's lines and
  payments in other currencies count at the one rate it holds for each (`sales_deal_rates`, taken
  from core in `src/modules/deals/rates.ts`); `src/money.ts` converts, for the UI too
  (`@sales/api/money`).
- Tests: `vite-plus/test` with `clientAs(orgId, permissions?, userId?)` from
  `src/test/client.ts`. Core is faked in memory (`src/test/fake-core.ts`:
  `addProduct`, `addCustomer`, `addCompany`); `eventsOf(orgId)` reads what was published.
  `src/test/setup.ts` gives each file its own database, owned by a role without
  BYPASSRLS, so row-level security is real in tests.
