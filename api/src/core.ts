import type { PluginManifest } from '@erxes/core-contract';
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
 * The actions members can be granted in core's roles. Team members, roles,
 * customers and products are core's; the plugin only names what it checks.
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
  [
    'team.manage',
    'Create, change and remove departments and branches, and who is in them',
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

/** What deals publish: automations start from these, and the timeline shows them. */
export const EVENTS = {
  dealCreated: 'sales.deal.created',
  dealMoved: 'sales.deal.moved',
  dealWon: 'sales.deal.won',
  dealLost: 'sales.deal.lost',
  dealAssigned: 'sales.deal.assigned',
  posOrderCreated: 'sales.pos_order.created',
  posOrderPaid: 'sales.pos_order.paid',
  ebarimtIssued: 'sales.ebarimt.issued',
} as const;

/** What automations can ask of sales: core POSTs `<api>/automations/actions/<type>`. */
export const ACTIONS = {
  dealCreate: 'sales.deal.create',
  checklistCreate: 'sales.checklist.create',
} as const;

const PRIORITY_OPTIONS = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'normal', label: 'Normal' },
  { value: 'low', label: 'Low' },
];

/**
 * What the plugin adds to core, sent on every start. Everything it names
 * starts with `sales.`. A new scope waits for the owner's approval.
 */
export const manifest = {
  title: 'Sales',
  description: 'Deals, pipelines and point of sale',
  version: config.version,
  ui: { remote: 'sales_ui', entry: config.uiEntryUrl },
  api: { url: `${config.publicUrl}/api` },
  scopes: ['customers:read', 'products:read', 'products:write'],
  permissions: CATALOG.map(([action, label, group]) => ({
    action: permission(action),
    label,
    group,
  })),
  events: [
    { type: EVENTS.dealCreated, label: 'Deal created', subject: 'customer' },
    { type: EVENTS.dealMoved, label: 'Deal moved to another stage', subject: 'customer' },
    { type: EVENTS.dealWon, label: 'Deal won', subject: 'customer' },
    { type: EVENTS.dealLost, label: 'Deal lost', subject: 'customer' },
    { type: EVENTS.posOrderCreated, label: 'POS order taken', subject: 'customer' },
    { type: EVENTS.posOrderPaid, label: 'POS order paid', subject: 'customer' },
    { type: EVENTS.ebarimtIssued, label: 'eBarimt receipt issued', subject: 'customer' },
  ],
  notificationKinds: [
    { kind: EVENTS.dealAssigned, label: 'A deal was assigned to me' },
    { kind: EVENTS.dealMoved, label: 'A deal I watch moved' },
  ],
  actions: [
    {
      type: ACTIONS.dealCreate,
      label: 'Create a deal',
      description: 'For the run’s customer or company, in the stage given',
      subject: 'any',
      fields: [
        { key: 'name', label: 'Name', type: 'text', required: true },
        { key: 'stageId', label: 'Stage id', type: 'text', required: true },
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
    },
    {
      type: ACTIONS.checklistCreate,
      label: 'Add a checklist to a deal',
      subject: 'any',
      fields: [
        { key: 'dealId', label: 'Deal id', type: 'text', required: true },
        { key: 'title', label: 'Title', type: 'text', required: true },
        { key: 'items', label: 'Items, one per line', type: 'longtext', required: false },
      ],
    },
  ],
  activityTypes: [
    { type: EVENTS.dealCreated, label: 'Deal created', icon: 'IconBriefcase', color: '#3B85F4' },
    { type: EVENTS.dealMoved, label: 'Deal moved', icon: 'IconBriefcase', color: '#F7CE53' },
    { type: EVENTS.dealWon, label: 'Deal won', icon: 'IconCash', color: '#27AE60' },
    { type: EVENTS.dealLost, label: 'Deal lost', icon: 'IconBriefcase', color: '#EA475D' },
    { type: EVENTS.posOrderPaid, label: 'POS order paid', icon: 'IconReceipt', color: '#27AE60' },
  ],
} satisfies PluginManifest;
