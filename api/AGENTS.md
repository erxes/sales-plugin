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
- Loyalty points are core's ledger (`core.forOrg(orgId).loyalty`); sales keeps campaigns, rules,
  vouchers, coupons and assignments, which name core's wallets. A change to a deal or POS order
  queues `queueRestate` in its transaction, and `modules/loyalty/scores/restate.ts` settles in core
  what the record stands for; a save that pays with points ends with `checkPointsPaid` and runs in
  `savePayingPoints`, so core takes the points before it commits. A till takes them as the cashier
  takes the payment (`posSpend`), under the id its order takes once pushed (`sales_pos_order_ids`).
- Deals take Data Extensions fields: core keeps the fields, `src/fields.ts` declares the
  manifest's `objects` and view (`sales_deal_fields`), and a deal keeps the values in
  `properties` by field id, checked with core's `dataValues.check` (`modules/deals/properties.ts`).
  Core's products, customers and companies carry theirs in `values`, by field key.
- A write a POS till reads (its settings, menu, tables, till passwords, prices, receipt rules)
  bumps the POS's `configRevision` in its transaction (`modules/pos/client/revision.ts`): the hub
  pulls the config again only when that moves.
- Money is an integer in the currency's smallest unit (`money()`), like core. A deal's lines and
  payments in other currencies count at the one rate it holds for each (`sales_deal_rates`, taken
  from core in `src/modules/deals/rates.ts`); `src/money.ts` converts, for the UI too
  (`@sales/api/money`).
- Tests: `vite-plus/test` with `clientAs(orgId, permissions?, userId?)` from
  `src/test/client.ts`. Core is faked in memory (`src/test/fake-core.ts`:
  `addProduct`, `addCustomer`, `addCompany`); `eventsOf(orgId)` reads what was published.
  `src/test/setup.ts` gives each file its own database, owned by a role without
  BYPASSRLS, so row-level security is real in tests.
