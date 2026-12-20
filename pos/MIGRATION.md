# Migrating the POS client

From erxes/erxes `f83fdc6069` (the commit `MIGRATION.md` ports): `apps/posclient-front`
(Next.js, 426 files) and `backend/plugins/posclient_api` (GraphQL, 17k lines, its own Mongo).
Both become the POS hub: `pos/server` and `pos/ui`. Core's Postgres commit `8d0ccd5b4e` deleted both
unchanged, so read them from git: `git show f83fdc6069:apps/posclient-front/<file>`.

## Shape

The hub runs in the shop, one per branch: `pos/server` (Express 5, oRPC, Drizzle on SQLite
through libSQL) serves `pos/ui` (React, built with rsbuild) with the old client's look: its
components, theme and classes, upgraded to Tailwind v4 by `@tailwindcss/upgrade`. The same stack as
`api/` and `ui/`; Next.js was dropped, since its server rendering gives a LAN nothing.

- Its pages are the till, kitchen and waiting screens. Every device in the shop opens the
  hub's URL, so they share orders while the internet is down.
- Its oRPC procedures are the devices' API. Live updates (kitchen, waiting, slots) go over
  server-sent events from the hub.
- It pulls `GET /pos-client/config` whenever `/pos-client/config/revision` moves, and pushes orders
  and covers to `/pos-client/orders` and `/pos-client/covers` through an outbox. The client id
  keeps a resent order from becoming a second one.
- Coupons, pricing plans, loyalty, buyers and online payments need the internet
  (`/pos-client/coupons/check`, `/pricing`, `/loyalty/*`, `/buyers/*`, `/invoices`). The hub asks
  `/pos-client/ping` (core answering) at most every 15 s and reports it in `sync.status`. Offline,
  the header says so, the till sells at the config's prices and turns off buyer search, coupons,
  points and online payments, each saying why.
- Bank terminals (Khan, Golomt, TDB, Capitron) are apps on the cashier's machine; the browser
  calls them on localhost, as before.

The old posclient's client-portal operations (`cp*`) served ecommerce and are not ported,
the same call `MIGRATION.md` made for `/ecommerce-bulk-operations`.

## Agreed changes to the API

- [x] Cashier sign-in. Old: `posUsers` synced from erxes with their password hash, `posLogin`
      by email and password. New: each admin and cashier gets a till password in the POS
      settings (`posPasswords`, `sales_pos_passwords`, scrypt); the config carries the hashes
      and the hub checks a sign-in itself, so it works offline. Same email and password screen.
- [x] eBarimt. Old: the posclient called the shop's PosAPI (`ebarimtUrl/rest/receipt`), which
      works offline and prints the receipt at the till. New: the hub does the same with the
      config's eBarimt config (`posApiUrl`, merchant) and how core's eBarimt taxes what it sells
      (`receiptTax`: the config's VAT and city tax, the products core's product rules tax
      otherwise, core's product groups), kept on the order when it is paid and built by sales'
      own builder (`@sales/api/ebarimt`). Settling a
      paid order makes the receipt in its transaction, then sends it: a person's with the buyer's
      8-digit code as consumer number, or a company's under the tax number of its register; lines
      taxed NOT_SEND print as an inner receipt. A refusal or an unreachable PosAPI keeps the sale
      paid and the receipt failed, with why, for the cashier to send again from History. A return
      gives issued receipts back (`DELETE /rest/receipt`). The printout shows the bill id, lottery
      and QR. The push carries the order's receipts (`receipts`, always, even none); sales keeps
      them in `sales_ebarimt_receipts` (`issuer` till, the POS's `ebarimtId`), idempotent by the
      hub's ids, and sends nothing to PosAPI for that order; erxes leaves sending again and
      returning them to the till
- [x] Core's eBarimt register: each receipt or return that went through, a till's and a deal's,
      is recorded with `ebarimt.recordReceipt` once the transaction that settled it commits
      (`api/src/modules/ebarimt/register.ts`): the sale as `pos_order` or `deal` and its id, the
      receipt's key as `dedupeKey`, its eBarimt config as `settingsId`, and a return's receipt
      (or a replaced one) recorded first as `previousId`. Core's id stays on the row
      (`coreReceiptId`); while core is out of reach the `ebarimt.record` job, and the order's next
      push, record it again. A failed receipt stays sales' own
- [x] Sales sends no receipt of its own for a POS order: the push always carries the till's
      (`receipts`, none by default), and the API's and e2e receipt flows run on deals and till
      receipts
- [x] Online payments. Old: `GenerateInvoiceUrl` and `invoiceUpdated` from the payment plugin. New:
      the payment dialog offers the POS's gateways (`paymentGateways`); the hub asks
      `/pos-client/invoices` for core's invoice (`payments.createInvoice` with the gateway,
      `taxReceipt: false`, the hub's order id as `pos_order` reference), shows its QR and links,
      and asks `/pos-client/invoices/check` every 3 s. Paid, the amount goes on the order under the
      gateway's key and the receipt dialog opens. Backing out, settling another way or deleting
      the order cancels a waiting one (`/pos-client/invoices/cancel`). Online only: the dialog
      says so
- [x] Remainders. `refetchRemainder` read stock from Erkhet. Now `/pos-client/remainders` answers
      what core can sell at the POS's branch and department, or Erkhet's stock when the POS's
      Erkhet settings name a stock account and location; the hub keeps a copy, takes paid orders
      off it, and with `checkRemainder` sells no more than it, offline too. Online, closing an
      order pushes it and asks `/pos-client/stock/take`, where core takes its goods with
      `requireStock`; short, the till says what is left.
- [x] Customers. `poscCustomers`, `poscCustomerDetail`, `poscCustomersAdd`, `poscCustomerForm`
      searched and made core contacts. Now `/pos-client/buyers` and `/pos-client/buyers/search`
      reach core through the SDK; offline, the till sells without a buyer. The till's buyer field
      searches as the cashier types (F9); adding a customer opens a form.

## Package

- [x] `pos/server` and `pos/ui` workspace packages, SQLite with Drizzle, zod at every edge
- [x] Root `build`, knip, React Doctor, `check:generated` and the lint preset cover `pos/`
- [x] `pos/AGENTS.md`
- [x] `pos/Dockerfile`: `pnpm image:pos-context`, then `docker build -f pos/Dockerfile .`; the
      SQLite file on the `/data` volume
- [x] CI pushes `erxes/sales-pos-hub:sha-<12>` and `:main` on pushes to main (`push-pos`);
      `pos/deploy` runs it on a shop computer with Docker, PosAPI on the host as
      `host.docker.internal`
- [ ] A Windows installer that sets the hub up without Docker
- [x] Contract types for `/pos-client/config` imported from `api/` (`@sales/api/pos-client`), written once
- [x] The same for the push routes' answers (`PushOrdersAnswer`, `PushCoverAnswer`)

## Setup and sync

- [x] First run: the POS token, as the old Init screen; the sales API is the hub's `SALES_URL` (`posConfigsFetch`)
- [x] Several POSes on one hub: the login screen's POS picker (`posclientConfigs`, `currentConfig`,
      `posChooseConfig`), and its Add POS, which takes one more POS's token
- [x] Pull the config again (`syncConfig`): the old erxes pushed each product and setting change to
      the client (`crudData`). Now sales counts every change a till reads (`configRevision`: POS
      settings, menu, tables, till passwords, pricing plans, receipt rules, core's product events);
      the hub asks every 30 s and pulls when it moved, and the devices read the new config within
      10 s. Hourly anyway, for what has no count (core's categories, rates, gateways), and on
      demand (Sync Config)
- [x] Outbox: push orders and covers every 30 s, retry, show what is waiting or refused (`syncOrders`).
      A cash-up erxes refused shows why on its row, is sent again from there, and every hour
- [x] Delete synced orders older than a date (`deleteOrders`): the old client's did nothing. An
      admin's, and only the orders no cash-up still has to count: ones a confirmed cash-up erxes
      has counted, ones no cashier took, and a cashier's who makes no cash-ups

## Settings erxes doesn't edit yet

- [x] The kitchen and waiting screens, `uiOptions` and `permissionConfig`: typed in
      `api/src/db/schema/posSettings.ts`, edited in the POS settings' Screens section

## Pages

- [x] Login screen (`posLogin`, `posCurrentUser`), clear session
- [x] Logout in the menu
- [x] The cashier switch: the old till had none past logout and sign-in. `posUsers` only fed the
      report's cashier filter, now the config's users; nothing used `posUserChanged`
- [x] `/`: the till, with the main, coffee shop and restaurant layouts and the barcode scanner
- [x] A new order: the header's New order button and the logo, asking first when the cart has
      unsaved changes (the old till only had the logo, and discarded them). Ordering clears the
      till for the next order; the order waits in the header and on its table
- [ ] The market, kiosk and mobile layouts (`modules/kiosk`, `modules/mobile`), with the kiosk's
      `/choose-type`: eat in or take away
- [x] Slots: tables and their status, live (`poscSlots`, `slotsStatusUpdated`)
- [x] A table's menu, as the old one's (`slotActions`): its unpaid orders, to open one; the open
      order, to move onto it; and a new order on it. The old till opened a busy table's order
      at once, so a second order on that table had no way in, and it listed several only by
      filtering the header. A free table still takes the till's new order with one tap
- [x] Payment dialog: cash and the POS's payment types, split amounts, eBarimt buyer
      (`ordersAddPayment`, `ordersSettlePayment`)
- [x] Company lookup on the receipt dialog (`ordersCheckCompany`): F10 picks a company's receipt,
      Enter checks its number at the tax office through `/pos-client/companies/find`, and the
      receipt prints its name
- [ ] Bank terminals (Khan, Golomt, TDB, Capitron), pay by product
- [x] `/progress`: the kitchen screen, live (`orderItemChangeStatus`, `orderItemsOrdered`), as the
      old header of ready orders, view settings and filter, with the orders in a record table and
      an order's lines to tick in the side panel; the hub starts and readies an order as its lines
      are done, and the kitchen ticket prints when it is ready
- [x] `/waiting`: the pick-up screen, live (`ordersOrdered`), as the old grid of numbers; a ready
      order completes once it has shown the POS's waiting time
- [x] `/history`: orders, detail, return and cancel (`fullOrders`, `ordersTotalCount`,
      `orderDetail`, `ordersReturn`, `ordersCancel`), as the old filters, columns, actions menu,
      detail sheet and return form; the hub checks the order password before a delete. A return
      is an admin's, as the old API refused a cashier's
- [x] `/cover`: cash-up (`covers`, `coverDetail`, `coverAmounts`, `coversAdd`, `coversEdit`,
      `coversConfirm`, `coversRemove`), as the old list (date range, actions menu) and detail page.
      Fetching the amounts makes the cash-up on the hub, as the old draft, and counts its
      cashier's paid orders since their cash-up before: a return is netted by how the money went
      back, and each type but cash starts counted at what was sold, as before. The hub now keeps
      what the old client took from the till: the dates and what the orders came to, and refuses
      an end still to come, one not after the cash-up before, and a change of end under a later
      cash-up. Saving, confirming and deleting each run in one transaction
- [x] Terminal results on a cash-up (`posclientCoverTerminalResultSave`): each bank card type the
      POS takes (`golomtCard`, `khaanCard`, `TDBCard`, `capitron`) settles its terminal from the
      cash-up, booked on the hub before the terminal is called and kept once answered; a request
      the browser lost is finished without calling the terminal again. Saving and confirming
      need each bank settled, and confirming none still out. The Golomt terminal's id and port
      are the device's settings
- [x] A cash-up the office deletes in erxes comes back to be corrected (`covers.remove`, the old
      `reconf`): sales keeps it as sent back until the hub, which asks on the cash-up page, on
      Resync and hourly, has opened it again
- [x] `/report`: daily report (`dailyReport`) by cashier, date type and time range, printed as the
      old receipt
- [x] `/order-logs`: change logs (`posclientOrderChangeLogs`, `posclientOrderAuditLogs`,
      `posclientCartAuditRecord`), as the old admin page: the hub logs an order made, changed,
      cancelled or returned and a cash-up deleted, with the fields and lines before and after; the
      till keeps each line a cashier takes off or lessens until the hub has it. Admins see them by
      order number, source, user and day, and under an order's detail in history
- [x] `/settings`: as the old card over the till: who is signed in, the layout, resync config and
      orders, fetch remainders, the outbox and deleting sent orders, the scroll bars' width, and
      printing only new lines on the kitchen ticket that ordering prints without a kitchen screen
- [x] Remainders on the products, the in-stock filter and Fetch remainders
- [ ] Printers (QZ Tray), paper width
- [x] `/extended`: the customer-facing screen beside the till, as the old one: the cart, the buyer,
      the payments so far, what is left, and a thank-you once paid; it reads the till's cart and open
      order from the device's storage and payments live from the hub
- [x] Printouts: the sale's receipt, the kitchen ticket and the customer's bill (`/reciept/ebarimt`,
      `/reciept/progress`), printed in place
- [x] The cash-up's receipt (`/reciept/cover`): in a side sheet from the list, printed in place

## Orders

- [x] `ordersAdd`, `ordersEdit`, `orderChangeStatus`, `ordersFinish`
- [x] Order totals, numbering and package lines: add-ons, delivery, service charge (`utils/orderUtils.ts`)
- [x] Direct discounts (`utils/discountInfos.ts`, `directDiscount`): admins' and cashiers' limits in
      the POS settings' Screens section; the hub checks them and spreads the discount on the lines
- [x] Coupons (`poscCouponCheck`): the loyalty row under the buyer and its dialog take a code; the
      hub checks it at `/pos-client/coupons/check` whenever it prices the order, saving or previewing
      it (`orders.preview`), so the cart shows each line's percent and the total before it is saved;
      a paid push redeems it
- [x] Pricing plans (`checkPricing`, `utils/pricing.ts`, `getPriceInfo`, `poscPricingSchedule`): the
      hub asks `/pos-client/pricing` whenever it prices an order, saving or previewing it, for its
      lines and add-ons, and takes each line's plan discount off every unit (or raises its price).
      The coupon then counts on what the plans left, and the cashier's direct discount on what both
      left, its limit checked on that. The units plans give free are lines the cashier can't edit,
      on which the kitchen keeps its progress. Each line keeps the plans' names and windows, so the
      cart says why it costs less and the receipt names them, and a banner says where the cart's
      scheduled plans stand, pricing the cart again as a window opens or closes. Offline, or when
      the sales API is slow (5 s), the order sells at the config's prices and the banner says so
- [ ] Product conditions (`poscProductConditions`, a line's condition code)
- [x] Loyalty (`poscCustomerLoyalty`, `poscLoyaltyEarnPreview`): the row under the buyer shows
      their points and tier, its dialog each programme's balance, what expires next and
      what the sale earns (`/pos-client/loyalty/owner`, `/pos-client/loyalty/earn-preview`), online
      only. `poscLoyaltyPreview` is `orders.preview`
- [x] Paying with points (new; the old client had none): the payment dialog offers the POS's programme
      payment types with what the buyer's points may pay (`/pos-client/loyalty/spend-limit`); the
      hub checks each points payment with the push's own check (`/pos-client/loyalty/spend-check`)
      before it takes it, sends the paid order at once so the next sale can't spend the same points,
      drops the points part when the buyer changes, and returns it only as points
- [ ] Vouchers (`/pos-client/vouchers/buyer`, `/pos-client/vouchers/check`): sales has them; the
      till doesn't pick one yet
- [x] Product search and categories (`poscProducts`, `poscProductCategories`)
- [ ] Product images (core's file ids need a URL the hub can serve) and similar products
      (`poscProductSimilarities`, `poscProductBulkSimilarity`)
- [x] `ordersConvertToDeal`: the old front never called it; sales makes the deal itself from the POS's
      `cardsConfig` once the order is paid, and from its `deliveryConfig` once a delivery is done
