import { createCoreClient } from '@erxes/plugin-sdk';
import { config, PLUGIN } from '#/config.ts';
import { LOYALTY_TIMELINE } from '#/loyalty-manifest.ts';

/**
 * Core, called as this plugin: `core.forOrg(orgId).products.lookup({ ids })`.
 * Tokens last 15 minutes and carry the scopes the organisation granted.
 * Call core from the API only, outside request transactions.
 */
export const core = createCoreClient({
  coreUrl: config.coreUrl,
  plugin: PLUGIN,
  clientSecret: config.pluginSecret,
});

const GROUPS = {
  deals: 'Sales: deals',
  setup: 'Sales: boards and pipelines',
  pos: 'Sales: point of sale',
  ebarimt: 'Sales: eBarimt',
  erkhet: 'Sales: Erkhet',
  loyalty: 'Sales: loyalty',
  pricing: 'Sales: pricing',
  papa: 'Sales: Papa delivery',
};

/**
 * The actions members can be granted in core's roles. Team members, roles, branches,
 * departments, customers and products are core's; the plugin only names what it checks.
 */
export const CATALOG = [
  ['deal.view', 'View deals in the pipelines they can see', GROUPS.deals],
  ['deal.manage', 'Create deals, change them and their products', GROUPS.deals],
  ['deal.change_prices', 'Sell products on deals at a price other than their own', GROUPS.deals],
  ['deal.remove_products', 'Remove products from deals', GROUPS.deals],
  ['deal.archive', 'Archive and restore deals', GROUPS.deals],
  ['deal.remove', 'Delete deals', GROUPS.deals],
  ['deal.track_time', 'Start and stop the time tracker on deals', GROUPS.deals],
  ['deal.import', 'Import deals from a spreadsheet', GROUPS.deals],
  ['deal.export', 'Export deals to a spreadsheet', GROUPS.deals],
  ['board.manage', 'Create, change and remove boards', GROUPS.setup],
  [
    'pipeline.manage',
    'Change pipelines, their stages and labels, and see private ones',
    GROUPS.setup,
  ],
  ['pos.view', 'See the POS list, their settings, menus and tables', GROUPS.pos],
  ['pos.manage', 'Create, change and remove POS, and issue their client tokens', GROUPS.pos],
  ['pos_order.view', 'See POS orders, their summaries and product sales', GROUPS.pos],
  ['pos_order.change_payments', 'Change how a POS order was paid', GROUPS.pos],
  ['pos_cover.view', 'See cash-up reports', GROUPS.pos],
  ['pos_cover.manage', 'Note on and remove cash-up reports', GROUPS.pos],
  ['ebarimt.view', 'See eBarimt settings and tax receipts', GROUPS.ebarimt],
  [
    'ebarimt.manage',
    'Change eBarimt settings and product rules, resend and return receipts',
    GROUPS.ebarimt,
  ],
  ['erkhet.view', 'See Erkhet settings, what went to Erkhet and its stock', GROUPS.erkhet],
  ['erkhet.manage', 'Change Erkhet settings and send deals and POS orders again', GROUPS.erkhet],
  ['loyalty.view', 'See loyalty wallets, accounts, balances and their history', GROUPS.loyalty],
  ['loyalty_wallet.manage', 'Create, change and archive loyalty wallets', GROUPS.loyalty],
  ['loyalty_account.freeze', 'Freeze and unfreeze loyalty accounts', GROUPS.loyalty],
  ['loyalty_account.set_tier', 'Set a loyalty account’s tier by hand', GROUPS.loyalty],
  ['loyalty_account.adjust', 'Add or take loyalty points by hand', GROUPS.loyalty],
  [
    'loyalty_campaign.manage',
    'Create, change and archive score campaigns, and where deals earn them',
    GROUPS.loyalty,
  ],
  [
    'loyalty_assignment.manage',
    'Create, change, run and archive loyalty assignments',
    GROUPS.loyalty,
  ],
  ['coupon.view', 'See coupon campaigns and their codes', GROUPS.loyalty],
  [
    'coupon.manage',
    'Create, change and remove coupon campaigns, and generate codes',
    GROUPS.loyalty,
  ],
  ['coupon.export', 'Export coupons to a spreadsheet', GROUPS.loyalty],
  ['voucher.view', 'See voucher campaigns and the vouchers they gave', GROUPS.loyalty],
  ['voucher.manage', 'Create, change and remove voucher campaigns', GROUPS.loyalty],
  ['voucher.issue', 'Give vouchers, and cancel, extend or mark them used', GROUPS.loyalty],
  ['voucher.export', 'Export vouchers to a spreadsheet', GROUPS.loyalty],
  ['pricing.view', 'See pricing plans and check what they give', GROUPS.pricing],
  [
    'pricing.manage',
    'Create, change and remove pricing plans and their fixed prices',
    GROUPS.pricing,
  ],
  ['papa.view', 'See Papa deliveries, the Papa account and the delivery report', GROUPS.papa],
  ['papa.send', 'Price, send, cancel and close Papa deliveries, and pay their fees', GROUPS.papa],
  ['papa.manage', 'Connect the Papa account and add its pick-up addresses', GROUPS.papa],
] as const;

type Action = (typeof CATALOG)[number][0];

export type Permission = `sales.${Action}`;

/** `permission('deal.view')` is `sales.deal.view`, as core's roles grant it. */
export const permission = (action: Action): Permission => `sales.${action}`;

/** Every permission sales names: an owner's, and an automation's. */
export const ALL_PERMISSIONS: Permission[] = CATALOG.map(([action]) => permission(action));

/** What sales publishes: automations start from these, and the timelines show them. */
export const EVENTS = {
  dealCreated: 'sales.deal.created',
  dealChanged: 'sales.deal.changed',
  dealMoved: 'sales.deal.moved',
  dealWon: 'sales.deal.won',
  dealLost: 'sales.deal.lost',
  dealAssigned: 'sales.deal.assigned',
  dealUnassigned: 'sales.deal.unassigned',
  dealLinked: 'sales.deal.linked',
  dealUnlinked: 'sales.deal.unlinked',
  dealProductsChanged: 'sales.deal.products_changed',
  dealChecklistChecked: 'sales.deal.checklist_checked',
  dealArchived: 'sales.deal.archived',
  dealRestored: 'sales.deal.restored',
  dealCopied: 'sales.deal.copied',
  posOrderCreated: 'sales.pos_order.created',
  posOrderPaid: 'sales.pos_order.paid',
  posOrderReturned: 'sales.pos_order.returned',
  posOrderPaymentsChanged: 'sales.pos_order.payments_changed',
  posCoverCreated: 'sales.pos_cover.created',
  posCoverClosed: 'sales.pos_cover.closed',
  ebarimtIssued: 'sales.ebarimt.issued',
  ebarimtReturned: 'sales.ebarimt.returned',
  leadConverted: 'sales.lead.converted',
} as const;

/** Core POSTs it to `<api>/jobs/leads.convert`: a won deal's or paid POS order's leads become customers. */
export const LEAD_JOB = 'leads.convert';

/** `<api>/jobs/units.sync`: copies core's branches and departments (`modules/teams/sync.ts`). */
export const UNITS_JOB = 'units.sync';

/** Core's branch and department events, which `<api>/events` gets. */
export const UNIT_EVENTS = 'core.unit.';

/** `<api>/jobs/erkhet.sync`: sends a document Erkhet has not answered yet (`modules/erkhet/jobs.ts`). */
export const ERKHET_JOB = 'erkhet.sync';

/** `<api>/jobs/ebarimt.send`: sends a receipt or return the first try missed (`modules/ebarimt/jobs.ts`). */
export const EBARIMT_JOB = 'ebarimt.send';

/** `<api>/jobs/ebarimt.record`: records a receipt in core's register once core answers (`modules/ebarimt/register.ts`). */
export const EBARIMT_RECORD_JOB = 'ebarimt.record';

/** `<api>/jobs/papa.send`: sends a paid delivery order to Papa on its own (`modules/papa/autoSend.ts`). */
export const PAPA_SEND_JOB = 'papa.send';

/** `<api>/jobs/papa.refresh`: asks Papa about the deliveries under way (`modules/papa/refresh.ts`). */
export const PAPA_REFRESH_JOB = 'papa.refresh';

/** Core's invoice events: what an online invoice paid goes on its deal (`modules/deals/invoices.ts`). */
export const PAYMENT_EVENTS = 'core.payment.';

/**
 * Accounting's answer after it posts a deal or POS order to its ledger, which sales keeps on the
 * record (`modules/accounting/responses.ts`).
 */
export const ACCOUNTING_RESPONDED = 'accounting.sale_sync.responded';

/**
 * Core's product events: every POS of the organisation pulls its menu again
 * (`modules/pos/client/revision.ts`).
 */
export const PRODUCT_EVENTS = 'core.product.';

/** Core's catalog and contact events Erkhet gets a copy of (`modules/erkhet/catalog.ts`). */
export const CATALOG_EVENTS = [PRODUCT_EVENTS, 'core.customer.', 'core.company.'] as const;

/**
 * The records with a timeline in erxes: core's Activity tab on each. An event's `entityType`
 * names the timeline it belongs on, and `entityId` the record.
 */
export const TIMELINES = {
  deal: 'sales.deal',
  posOrder: 'sales.pos_order',
  posCover: 'sales.pos_cover',
  loyaltyAccount: LOYALTY_TIMELINE,
} as const;

/** The deal or POS order an eBarimt receipt is for, as a timeline. */
export const TIMELINE_OF = { deal: TIMELINES.deal, pos_order: TIMELINES.posOrder } as const;
