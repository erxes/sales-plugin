import type { PluginManifest } from '@erxes/core-contract';
import { createCoreClient } from '@erxes/plugin-sdk';
import {
  AUTOMATION_ACTIONS,
  DEAL_DATA,
  MOVE_DATA,
  POS_ORDER_DATA,
  STAGE_DATA,
} from '#/automation-actions.ts';
import { config, PLUGIN } from '#/config.ts';
import { ECOMMERCE_READS, STORE_STOCK_JOB } from '#/ecommerce-manifest.ts';
import { LOYALTY_AUTOMATION_ACTIONS } from '#/loyalty-actions.ts';
import {
  LOYALTY_ACTIVITY_TYPES,
  LOYALTY_ASSIGN_JOB,
  LOYALTY_EVENT_TYPES,
  LOYALTY_PERIOD_JOB,
  LOYALTY_TIMELINE,
} from '#/loyalty-manifest.ts';
import { RELATIONS } from '#/relations.ts';
import { TRANSLATIONS } from '#/translations.ts';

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
};

/**
 * The actions members can be granted in core's roles. Team members, roles, branches,
 * departments, customers and products are core's; the plugin only names what it checks.
 */
const CATALOG = [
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

/** Core's invoice events: what an online invoice paid goes on its deal (`modules/deals/invoices.ts`). */
export const PAYMENT_EVENTS = 'core.payment.';

/**
 * Accounting's answer after it posts a deal or POS order to its ledger, which sales keeps on the
 * record (`modules/accounting/responses.ts`).
 */
export const ACCOUNTING_RESPONDED = 'accounting.sale_sync.responded';

/** Core's catalog and contact events Erkhet gets a copy of (`modules/erkhet/catalog.ts`). */
export const CATALOG_EVENTS = ['core.product.', 'core.customer.', 'core.company.'] as const;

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

// The colours of sales entries on a timeline.
const BLUE = '#3B85F4';
const GREEN = '#27AE60';
const YELLOW = '#F7CE53';
const RED = '#EA475D';
const PURPLE = '#7C3AED';
const GREY = '#888888';

/** The jobs that run only when the plugin queues them. */
const QUEUED_JOBS = [LEAD_JOB, ERKHET_JOB, EBARIMT_JOB, EBARIMT_RECORD_JOB, STORE_STOCK_JOB];

/**
 * What the plugin adds to core, sent on every start. Everything it names
 * starts with `sales.`. A new scope waits for the owner's approval.
 */
export const manifest = {
  title: 'Sales',
  description: 'Deals, pipelines and point of sale',
  version: config.version,
  // Sales sends its own eBarimt receipts (`modules/ebarimt`): core's never doubles them.
  taxReceipts: 'own',
  ui: { remote: 'sales_ui', entry: config.uiEntryUrl },
  // `server.ts` serves the procedures as REST at /api/v1 and their document here.
  api: {
    url: `${config.publicUrl}/api`,
    docs: [{ audience: 'member', path: '/openapi/member.json' }],
  },
  // customers:write: a won deal or a paid POS order makes its leads customers (`modules/leads`).
  // units:write: sales' own branches and departments go to core once (`modules/teams/sync.ts`).
  // users:read: the sellers' emails Erkhet records documents under (`modules/erkhet`).
  // views:read: a loyalty wallet lets only a segment's members earn (`modules/loyalty/eligibility.ts`).
  // views:read, customers:read: a loyalty assignment rewards a segment's members (`modules/loyalty/assignments`).
  // views:read: pricing plans for the customers, companies and products of shared views (`modules/pricing`).
  // payments: online invoices pay a deal's online payment types (`modules/deals/invoices.ts`);
  // payments:read also lists the gateways and eBarimt configs a POS or pipeline picks
  // (`modules/payments`).
  // exchange_rates:read: a deal's lines and payments in other currencies, and a POS's products
  // priced in them, count at the day's rate (`modules/deals/rates.ts`, `modules/pos/client/config.ts`).
  // events:read: accounting's answers after it posts deals and POS orders (`modules/accounting`).
  scopes: [
    'customers:read',
    'customers:write',
    'exchange_rates:read',
    'payments:read',
    'payments:write',
    'products:read',
    'products:write',
    'units:read',
    'units:write',
    'users:read',
    'views:read',
    'events:read',
  ],
  pluginReads: ECOMMERCE_READS,
  subscriptions: [
    `${UNIT_EVENTS}*`,
    `${PAYMENT_EVENTS}*`,
    ...CATALOG_EVENTS.map((prefix) => `${prefix}*`),
    ACCOUNTING_RESPONDED,
  ],
  jobs: [
    ...QUEUED_JOBS.map((name) => ({ name })),
    // On install, on approving these scopes, and nightly (03:00 in Ulaanbaatar).
    { name: UNITS_JOB, onInstall: true, cron: '0 19 * * *' },
    // Hourly, so each organisation's day starts on time in any time zone (`modules/loyalty/runs.ts`).
    { name: LOYALTY_PERIOD_JOB, cron: '5 * * * *' },
    // Hourly: starts the loyalty assignments that are due; each batch of a run is one more.
    { name: LOYALTY_ASSIGN_JOB, cron: '35 * * * *' },
  ],
  // Deals and POS orders in core's customer filter (`relations.ts`).
  relations: RELATIONS,
  permissions: CATALOG.map(([action, label, group]) => ({
    action: permission(action),
    label,
    group,
  })),
  events: [
    { type: EVENTS.dealCreated, label: 'Deal created', subject: 'customer', fields: STAGE_DATA },
    { type: EVENTS.dealChanged, label: 'Deal field changed', fields: DEAL_DATA },
    {
      type: EVENTS.dealMoved,
      label: 'Deal moved to another stage',
      subject: 'customer',
      fields: MOVE_DATA,
    },
    { type: EVENTS.dealWon, label: 'Deal won', subject: 'customer', fields: MOVE_DATA },
    { type: EVENTS.dealLost, label: 'Deal lost', subject: 'customer', fields: MOVE_DATA },
    { type: EVENTS.dealAssigned, label: 'Deal assigned', fields: DEAL_DATA },
    { type: EVENTS.dealUnassigned, label: 'Deal unassigned', fields: DEAL_DATA },
    {
      type: EVENTS.dealLinked,
      label: 'Customer or company linked to a deal',
      subject: 'customer',
      fields: DEAL_DATA,
    },
    {
      type: EVENTS.dealUnlinked,
      label: 'Customer or company unlinked from a deal',
      fields: DEAL_DATA,
    },
    { type: EVENTS.dealProductsChanged, label: 'Deal products changed', fields: DEAL_DATA },
    { type: EVENTS.dealChecklistChecked, label: 'Deal checklist item checked', fields: DEAL_DATA },
    { type: EVENTS.dealArchived, label: 'Deal archived', fields: DEAL_DATA },
    { type: EVENTS.dealRestored, label: 'Deal restored', fields: DEAL_DATA },
    { type: EVENTS.dealCopied, label: 'Deal copied', fields: DEAL_DATA },
    {
      type: EVENTS.posOrderCreated,
      label: 'POS order taken',
      subject: 'customer',
      fields: POS_ORDER_DATA,
    },
    {
      type: EVENTS.posOrderPaid,
      label: 'POS order paid',
      subject: 'customer',
      fields: POS_ORDER_DATA,
    },
    {
      type: EVENTS.posOrderReturned,
      label: 'POS order returned',
      subject: 'customer',
      fields: POS_ORDER_DATA,
    },
    { type: EVENTS.posOrderPaymentsChanged, label: 'POS order payments changed' },
    { type: EVENTS.posCoverCreated, label: 'Cash-up sent' },
    { type: EVENTS.posCoverClosed, label: 'Cash-up confirmed' },
    { type: EVENTS.ebarimtIssued, label: 'eBarimt receipt issued', subject: 'customer' },
    { type: EVENTS.ebarimtReturned, label: 'eBarimt receipt returned' },
    { type: EVENTS.leadConverted, label: 'Lead became a customer', subject: 'customer' },
    ...LOYALTY_EVENT_TYPES,
  ],
  notificationKinds: [
    { kind: EVENTS.dealAssigned, label: 'A deal was assigned to me' },
    { kind: EVENTS.dealMoved, label: 'A deal I watch moved' },
  ],
  actions: [...AUTOMATION_ACTIONS, ...LOYALTY_AUTOMATION_ACTIONS],
  timelines: [
    { type: TIMELINES.deal, label: 'Deal', permission: permission('deal.view') },
    { type: TIMELINES.posOrder, label: 'POS order', permission: permission('pos_order.view') },
    { type: TIMELINES.posCover, label: 'Cash-up', permission: permission('pos_cover.view') },
    {
      type: TIMELINES.loyaltyAccount,
      label: 'Loyalty account',
      permission: permission('loyalty.view'),
    },
  ],
  activityTypes: [
    { type: EVENTS.dealCreated, label: 'Deal created', icon: 'IconBriefcase', color: BLUE },
    { type: EVENTS.dealChanged, label: 'Deal changed', icon: 'IconFileText', color: GREY },
    { type: EVENTS.dealMoved, label: 'Deal moved', icon: 'IconBriefcase', color: YELLOW },
    { type: EVENTS.dealWon, label: 'Deal won', icon: 'IconCash', color: GREEN },
    { type: EVENTS.dealLost, label: 'Deal lost', icon: 'IconBriefcase', color: RED },
    { type: EVENTS.dealAssigned, label: 'Assigned', icon: 'IconUserCheck', color: BLUE },
    { type: EVENTS.dealUnassigned, label: 'Unassigned', icon: 'IconUserCheck', color: GREY },
    { type: EVENTS.dealLinked, label: 'Linked', icon: 'IconUsers', color: BLUE },
    { type: EVENTS.dealUnlinked, label: 'Unlinked', icon: 'IconUsers', color: GREY },
    { type: EVENTS.dealProductsChanged, label: 'Products', icon: 'IconPackage', color: PURPLE },
    {
      type: EVENTS.dealChecklistChecked,
      label: 'Checklist',
      icon: 'IconChecklist',
      color: GREEN,
    },
    { type: EVENTS.dealArchived, label: 'Deal archived', icon: 'IconBriefcase', color: GREY },
    { type: EVENTS.dealRestored, label: 'Deal restored', icon: 'IconBriefcase', color: BLUE },
    { type: EVENTS.dealCopied, label: 'Deal copied', icon: 'IconBriefcase', color: BLUE },
    { type: EVENTS.posOrderCreated, label: 'POS order taken', icon: 'IconReceipt', color: BLUE },
    { type: EVENTS.posOrderPaid, label: 'POS order paid', icon: 'IconReceipt', color: GREEN },
    { type: EVENTS.posOrderReturned, label: 'POS order returned', icon: 'IconReceipt', color: RED },
    {
      type: EVENTS.posOrderPaymentsChanged,
      label: 'Payments changed',
      icon: 'IconCreditCard',
      color: YELLOW,
    },
    { type: EVENTS.posCoverCreated, label: 'Cash-up sent', icon: 'IconCash', color: BLUE },
    { type: EVENTS.posCoverClosed, label: 'Cash-up confirmed', icon: 'IconCash', color: GREEN },
    { type: EVENTS.ebarimtIssued, label: 'eBarimt issued', icon: 'IconReceipt', color: GREEN },
    { type: EVENTS.ebarimtReturned, label: 'eBarimt returned', icon: 'IconReceipt', color: RED },
    ...LOYALTY_ACTIVITY_TYPES,
  ],
  translations: TRANSLATIONS,
} satisfies PluginManifest;
