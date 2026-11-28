import type { PluginManifest } from '@erxes/core-contract';
import { permission } from '#/core.ts';

/**
 * The Data Extensions record type of deals: members add fields to it in core, the UI config's
 * `dataFields` names it, and `dataValues.check` checks a deal's values against it.
 */
export const DEAL_FIELDS_TYPE = 'sales.deal';

/**
 * Sales' record types that take Data Extensions fields (the manifest's `objects`). Core reads
 * each from its view in `drizzle/0027_deal_fields.sql`: the values by field id as
 * `custom_fields`, and the columns below for formulas and rollups. Money is in the smallest unit.
 */
export const OBJECTS = [
  {
    type: DEAL_FIELDS_TYPE,
    label: 'Deals',
    singularLabel: 'Deal',
    icon: 'IconBriefcase',
    permission: permission('deal.view'),
    updatePermission: permission('deal.manage'),
    view: 'sales_deal_fields',
    fields: [
      { key: 'name', label: 'Name', type: 'text' },
      { key: 'amount', label: 'Amount', type: 'number', money: true },
      { key: 'status', label: 'Status', type: 'select', options: ['Open', 'Won', 'Lost'] },
      { key: 'pipeline', label: 'Pipeline', type: 'text' },
      { key: 'stage', label: 'Stage', type: 'text' },
      {
        key: 'priority',
        label: 'Priority',
        type: 'select',
        options: ['Critical', 'High', 'Normal', 'Low'],
      },
      { key: 'assigned', label: 'Assigned to', type: 'member', array: true },
      { key: 'created_at', label: 'Created', type: 'date' },
      { key: 'closes_at', label: 'Close date', type: 'date' },
    ],
  },
] satisfies NonNullable<PluginManifest['objects']>;
