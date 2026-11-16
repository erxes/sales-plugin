import type { DataField, PluginManifest } from '@erxes/core-contract';

/** What automations can ask of sales: core POSTs `<api>/automations/actions/<type>`. */
export const ACTIONS = {
  dealCreate: 'sales.deal.create',
  checklistCreate: 'sales.checklist.create',
} as const;

/** What an action's `plugin_record` inputs pick: `GET <api>/automations/records/<type>`. */
export const RECORD_TYPES = { pipeline: 'pipeline', stage: 'stage' } as const;

const PRIORITY_OPTIONS = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'normal', label: 'Normal' },
  { value: 'low', label: 'Low' },
];

/** What a deal event carries, for later automation steps to insert. */
export const DEAL_DATA: DataField[] = [
  { key: 'dealId', label: 'Deal', type: 'text' },
  { key: 'name', label: 'Deal name', type: 'text' },
];

/** The automation actions sales answers (`modules/automations/actions.ts`). */
export const AUTOMATION_ACTIONS = [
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
] satisfies NonNullable<PluginManifest['actions']>;
