import type { PluginManifest } from '@erxes/core-contract';
import { ASSISTANT_SKILLS } from '#/assistant.ts';
import {
  AUTOMATION_ACTIONS,
  DEAL_DATA,
  MOVE_DATA,
  POS_ORDER_DATA,
  STAGE_DATA,
} from '#/automation-actions.ts';
import { config } from '#/config.ts';
import {
  ACCOUNTING_RESPONDED,
  CATALOG,
  CATALOG_EVENTS,
  EBARIMT_JOB,
  EBARIMT_RECORD_JOB,
  ERKHET_JOB,
  EVENTS,
  LEAD_JOB,
  PAPA_REFRESH_JOB,
  PAPA_SEND_JOB,
  PAYMENT_EVENTS,
  permission,
  POS_STOCK_JOB,
  TIMELINES,
  UNIT_EVENTS,
  UNITS_JOB,
} from '#/core.ts';
import { OBJECTS } from '#/fields.ts';
import { LOYALTY_AUTOMATION_ACTIONS } from '#/loyalty-actions.ts';
import {
  LOYALTY_ACTIVITY_TYPES,
  LOYALTY_ASSIGN_JOB,
  LOYALTY_EVENT_TYPES,
  LOYALTY_POINTS_JOB,
  LOYALTY_REFUND_JOB,
} from '#/loyalty-manifest.ts';
import { RELATIONS } from '#/relations.ts';
import { TRANSLATIONS } from '#/translations.ts';

// The colours of sales entries on a timeline.
const BLUE = '#3B85F4';
const GREEN = '#27AE60';
const YELLOW = '#F7CE53';
const RED = '#EA475D';
const PURPLE = '#7C3AED';
const GREY = '#888888';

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
  // views:read: a score campaign lets only a segment's members earn (`modules/loyalty/scores/earn.ts`).
  // views:read, customers:read: a loyalty assignment rewards a segment's members (`modules/loyalty/assignments`).
  // loyalty:read, loyalty:write: points live in core's loyalty programmes that list sales; deals and
  // POS orders earn and pay with them, assignments and purchases give and take them, and sales
  // sets the tiers of programmes without thresholds (`modules/loyalty`).
  // views:read: pricing plans for the customers, companies and products of shared views (`modules/pricing`).
  // payments: online invoices pay a deal's online payment types (`modules/deals/invoices.ts`);
  // payments:read also lists the gateways and eBarimt configs a POS or pipeline picks
  // (`modules/payments`).
  // exchange_rates:read: a deal's lines and payments in other currencies, and a POS's products
  // priced in them, count at the day's rate (`modules/deals/rates.ts`, `modules/pos/client/config.ts`).
  // events:read: accounting's answers after it posts deals and POS orders (`modules/accounting`).
  // inventories:write: a POS order's goods go out of core's stock, and its till takes them with
  // `requireStock` before it is paid (`modules/pos/stock.ts`); products:read reads the stock.
  pluginReads: [
    {
      plugin: 'frontline',
      permissions: ['frontline.inbox.view'],
      reason: 'Confirm the member can read the conversation before creating a deal from it.',
    },
  ],
  scopes: [
    'customers:read',
    'customers:write',
    'exchange_rates:read',
    'inventories:write',
    'loyalty:read',
    'loyalty:write',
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
  subscriptions: [
    `${UNIT_EVENTS}*`,
    `${PAYMENT_EVENTS}*`,
    ...CATALOG_EVENTS.map((prefix) => `${prefix}*`),
    ACCOUNTING_RESPONDED,
  ],
  jobs: [
    { name: LEAD_JOB },
    // On install, on approving these scopes, and nightly (03:00 in Ulaanbaatar).
    { name: UNITS_JOB, onInstall: true, cron: '0 19 * * *' },
    { name: ERKHET_JOB },
    { name: EBARIMT_JOB },
    { name: EBARIMT_RECORD_JOB },
    // A deal's or POS order's points, restated in core once it commits.
    { name: LOYALTY_POINTS_JOB },
    // Points that bought a voucher or a coupon code never given go back.
    { name: LOYALTY_REFUND_JOB },
    // Hourly: starts the loyalty assignments that are due; each batch of a run is one more.
    { name: LOYALTY_ASSIGN_JOB, cron: '35 * * * *' },
    // A POS order's goods, sent to core's stock again until core answers.
    { name: POS_STOCK_JOB },
    { name: PAPA_SEND_JOB },
    // Every two minutes: Papa can't call back yet, so erxes asks about deliveries under way.
    { name: PAPA_REFRESH_JOB, cron: '*/2 * * * *' },
  ],
  // Deals and POS orders in core's customer filter (`relations.ts`).
  relations: RELATIONS,
  // Deals take Data Extensions fields (`fields.ts`).
  objects: OBJECTS,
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
  assistant: { skills: ASSISTANT_SKILLS },
  timelines: [
    { type: TIMELINES.deal, label: 'Deal', permission: permission('deal.view') },
    { type: TIMELINES.posOrder, label: 'POS order', permission: permission('pos_order.view') },
    { type: TIMELINES.posCover, label: 'Cash-up', permission: permission('pos_cover.view') },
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
