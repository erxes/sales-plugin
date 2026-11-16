import type { DataField, PluginManifest } from '@erxes/core-contract';
import { createCoreClient } from '@erxes/plugin-sdk';
import { config, PLUGIN } from '#/config.ts';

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
};

/**
 * The actions members can be granted in core's roles. Team members, roles, branches,
 * departments, customers and products are core's; the plugin only names what it checks.
 */
const CATALOG = [
  ['deal.view', 'View deals in the pipelines they can see', GROUPS.deals],
  ['deal.manage', 'Create deals, change them and their products', GROUPS.deals],
  ['deal.archive', 'Archive and restore deals', GROUPS.deals],
  ['deal.remove', 'Delete deals', GROUPS.deals],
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

/**
 * The records with a timeline in erxes: core's Activity tab on each. An event's `entityType`
 * names the timeline it belongs on, and `entityId` the record.
 */
export const TIMELINES = {
  deal: 'sales.deal',
  posOrder: 'sales.pos_order',
  posCover: 'sales.pos_cover',
} as const;

/** The deal or POS order an eBarimt receipt is for, as a timeline. */
export const TIMELINE_OF = { deal: TIMELINES.deal, pos_order: TIMELINES.posOrder } as const;

/** What automations can ask of sales: core POSTs `<api>/automations/actions/<type>`. */
export const ACTIONS = {
  dealCreate: 'sales.deal.create',
  checklistCreate: 'sales.checklist.create',
} as const;

/** What an action's `plugin_record` inputs pick: `GET <api>/automations/records/<type>`. */
export const RECORD_TYPES = { pipeline: 'pipeline', stage: 'stage' } as const;

// The colours of sales entries on a timeline.
const BLUE = '#3B85F4';
const GREEN = '#27AE60';
const YELLOW = '#F7CE53';
const RED = '#EA475D';
const PURPLE = '#7C3AED';
const GREY = '#888888';

const PRIORITY_OPTIONS = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'normal', label: 'Normal' },
  { value: 'low', label: 'Low' },
];

// What deal and POS events carry (`modules/deals/activity.ts`, `modules/pos/client/sync.ts`),
// for later automation steps to insert: "Add a checklist" to the deal that was created.
const DEAL_DATA: DataField[] = [
  { key: 'dealId', label: 'Deal', type: 'text' },
  { key: 'name', label: 'Deal name', type: 'text' },
];

const STAGE_DATA: DataField[] = [
  ...DEAL_DATA,
  { key: 'stageName', label: 'Stage', type: 'text' },
  { key: 'pipelineId', label: 'Pipeline', type: 'text' },
];

const MOVE_DATA: DataField[] = [
  ...STAGE_DATA,
  { key: 'fromStageName', label: 'Previous stage', type: 'text' },
  { key: 'totalAmount', label: 'Amount', type: 'number' },
  { key: 'currency', label: 'Currency', type: 'text' },
];

const POS_ORDER_DATA: DataField[] = [
  { key: 'orderId', label: 'POS order', type: 'text' },
  { key: 'number', label: 'Order number', type: 'text' },
  { key: 'totalAmount', label: 'Amount', type: 'number' },
  { key: 'currency', label: 'Currency', type: 'text' },
];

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
  scopes: [
    'customers:read',
    'customers:write',
    'products:read',
    'products:write',
    'units:read',
    'units:write',
  ],
  subscriptions: [`${UNIT_EVENTS}*`],
  jobs: [
    { name: LEAD_JOB },
    // On install, on approving these scopes, and nightly (03:00 in Ulaanbaatar).
    { name: UNITS_JOB, onInstall: true, cron: '0 19 * * *' },
  ],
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
  ],
  notificationKinds: [
    { kind: EVENTS.dealAssigned, label: 'A deal was assigned to me' },
    { kind: EVENTS.dealMoved, label: 'A deal I watch moved' },
  ],
  actions: [
    {
      type: ACTIONS.dealCreate,
      label: 'Create a deal',
      description: 'A deal for the run’s customer or company',
      subject: 'any',
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true },
        {
          key: 'pipelineId',
          label: 'Pipeline',
          type: 'plugin_record',
          recordType: RECORD_TYPES.pipeline,
          required: true,
        },
        {
          key: 'stageId',
          label: 'Stage',
          type: 'plugin_record',
          recordType: RECORD_TYPES.stage,
          dependsOn: 'pipelineId',
          required: true,
        },
        { key: 'description', label: 'Description', type: 'longtext', required: false },
        { key: 'assignedUserIds', label: 'Assignees', type: 'members', required: false },
        {
          key: 'priority',
          label: 'Priority',
          type: 'select',
          required: false,
          options: PRIORITY_OPTIONS,
        },
        { key: 'closeDate', label: 'Close date', type: 'date', required: false },
      ],
      // `modules/automations/actions.ts` answers these.
      outputs: [...DEAL_DATA, { key: 'number', label: 'Deal number', type: 'text' }],
    },
    {
      type: ACTIONS.checklistCreate,
      label: 'Add a checklist to a deal',
      description: 'To a deal from the trigger or an earlier “Create a deal” step',
      subject: 'any',
      fields: [
        {
          key: 'dealId',
          label: 'Deal',
          type: 'text',
          required: true,
          placeholder: 'Insert data → Deal',
          description: 'Use { } to insert the deal from the trigger or an earlier step',
        },
        { key: 'title', label: 'Title', type: 'text', required: true },
        { key: 'items', label: 'Items, one per line', type: 'longtext', required: false },
      ],
      outputs: [
        { key: 'checklistId', label: 'Checklist', type: 'text' },
        { key: 'items', label: 'Items added', type: 'number' },
      ],
    },
  ],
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
  ],
} satisfies PluginManifest;
