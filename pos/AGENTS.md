# pos

The POS hub: one per shop, selling while the internet is down. It ports the old posclient
(`apps/posclient-front` and `backend/plugins/posclient_api`); `MIGRATION.md` here lists what is
ported.

- `server/` is the hub's API, shaped like `api/`: Express 5, oRPC procedures in
  `server/src/router.ts`, Drizzle on a local SQLite file through libSQL (`DATA_URL`). Settings
  come from `server/src/config.ts` only; `SALES_URL` is the sales API it syncs with.
- The hub talks to the sales API only over `/pos-client` (`api/src/modules/pos/client`), signed
  with the POS token. It parses every answer with the schemas in
  `api/src/modules/pos/client/contract.ts` (`@sales/api/pos-client`).
- What erxes saves reaches the till with no one pressing Sync: the hub asks for the POS's
  `configRevision` every 30 s and pulls the config when it moved (`configs/stored.ts`), and each
  device reads it again once `configs.list` shows a new `pulledAt`.
- Cashiers sign in with their email and the till password set in erxes' POS settings. The hub
  checks it against the hash in the config, so sign-in works offline (`server/src/auth`).
- A hub sells for each POS whose token it was given: the first at Init, more through the login
  screen's Add POS. With two or more, the login screen's picker chooses the device's POS.
- A cash-up (cover) is the control that catches missing money, so the hub owns its facts: its
  dates and what its cashier's paid orders took come from `covers.fetchAmounts`, never from the
  till, which sends only what was counted. Its parts are the sales API's `CoverDetail`, kept and
  pushed unchanged, so erxes shows what the cashier saw. Returns and the cleanup of sent orders
  are admins', because either can change what a cash-up counts.
- `ui/` is the till, a single-page app the hub serves (`UI_DIR`), ported from the old POS client
  to React Router, oRPC and Tailwind v4. Every screen is built on erxes-ui (`erxes-ui`, erxes's
  design system), as erxes web and the plugin UI are: its components, `PageHeader`, `AppLayout`,
  `RecordTable`, `Filter` and the `Panel*` rows, `toast`, `@tabler/icons-react`, and its theme
  (`ui/src/styles.css` imports `erxes-ui/styles.css` and adds only the till's big text sizes and
  the thermal print CSS). Style the erxes-ui way (its `AGENTS.md`: a component owns its colour and
  type, `className` carries layout). The till runs without web, so it mounts erxes-ui's
  translations itself (`ui/src/i18n`, copies of web's) and `NuqsAdapter` for URL state. Data goes
  through `ui/src/lib/orpc.ts` and the atoms in `ui/src/store`.
- Lint: every preset rule for `api/` holds for `pos/server/`; `pos/ui/` gets every React rule of
  `ui/`, but not the ones that keep a plugin page on erxes-ui (`vite.config.ts`).
- Schema: edit `server/src/db/schema.ts`, then run `pnpm db:generate` in `pos/server`. The hub
  applies migrations on start; `pnpm check:generated` fails on drift.
- Development: `SALES_URL=http://localhost:3399 pnpm dev:pos` runs the hub on 3499 and the till
  on 3498, which proxies `/rpc` to the hub; Ctrl+C stops both. `pnpm dev:pos-server` and
  `pnpm dev:pos-ui` run one each. `SALES_URL` can go in `pos/server/.env`, which `config.ts`
  reads. The hub's dev script watches only `src`: an `--env-file` flag would make watch mode
  restart it on every `pos.db` write.
- Image: `pnpm image:pos-context`, then `docker build -f pos/Dockerfile .` from the repo root.
  The sales API is bundled into the hub's `dist`; libSQL's native module installs in the image.
  CI pushes it to Docker Hub as `erxes/sales-pos-hub`; `deploy/compose.yaml` runs it in a shop.
- eBarimt: the hub issues receipts at the shop's PosAPI with sales' builder
  (`@sales/api/ebarimt`), never the sales API, and pushes them with their order (`server/src/ebarimt`).
  It taxes them as core's eBarimt does: the config's `receiptTax` (the POS's VAT and city tax, the
  products core's product rules tax otherwise, core's product groups), kept on the order and its
  lines when it is paid (`taxInfo`), so its receipt and erxes see the tax it was sold with.
