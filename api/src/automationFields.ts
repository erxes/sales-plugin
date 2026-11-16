import type { DataField } from '@erxes/core-contract';

// What deal and POS events carry (`modules/deals/activity.ts`, `modules/pos/client/sync.ts`),
// for later automation steps to insert: "Add a checklist" to the deal that was created.
// The manifest in `core.ts` names them.

export const PRIORITY_OPTIONS = [
  { value: 'critical', label: 'Critical' },
  { value: 'high', label: 'High' },
  { value: 'normal', label: 'Normal' },
  { value: 'low', label: 'Low' },
];

export const DEAL_DATA: DataField[] = [
  { key: 'dealId', label: 'Deal', type: 'text' },
  { key: 'name', label: 'Deal name', type: 'text' },
];

export const STAGE_DATA: DataField[] = [
  ...DEAL_DATA,
  { key: 'stageName', label: 'Stage', type: 'text' },
  { key: 'pipelineId', label: 'Pipeline', type: 'text' },
];

export const MOVE_DATA: DataField[] = [
  ...STAGE_DATA,
  { key: 'fromStageName', label: 'Previous stage', type: 'text' },
  { key: 'totalAmount', label: 'Amount', type: 'number' },
  { key: 'currency', label: 'Currency', type: 'text' },
];

export const POS_ORDER_DATA: DataField[] = [
  { key: 'orderId', label: 'POS order', type: 'text' },
  { key: 'number', label: 'Order number', type: 'text' },
  { key: 'totalAmount', label: 'Amount', type: 'number' },
  { key: 'currency', label: 'Currency', type: 'text' },
];
