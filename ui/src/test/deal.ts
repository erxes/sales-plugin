import type { DealDetail } from '~/lib/types.ts';
import type { DealLoyalty } from '@/loyalty/scores/dealLoyalty.ts';

/** When the fixtures were made. */
export const now = new Date('2026-11-20T00:00:00Z');

/** `loyaltyPoints.ofDeal` for a deal no campaign touches: nothing moved, nothing ahead. */
export const noLoyalty: DealLoyalty = {
  customerId: null,
  entries: [],
  tierLogs: [],
  earns: [],
  refundStageIds: [],
  tiers: [],
};

/**
 * Deal `deal-1` of 0 MNT in stage `stage-1` of pipeline `pipe-1`, with no lines, contacts or
 * payments; `fields` change it.
 */
export const dealOf = (fields: Partial<DealDetail> = {}): DealDetail => ({
  id: 'deal-1',
  stageId: 'stage-1',
  initialStageId: 'stage-1',
  parentId: null,
  number: null,
  name: 'Fleet service',
  description: '',
  order: 0,
  priority: null,
  startDate: null,
  closeDate: null,
  stageChangedAt: now,
  reminderMinutes: null,
  isComplete: false,
  assignedUserIds: [],
  watcherIds: [],
  labelIds: [],
  departmentIds: [],
  branchIds: [],
  customerId: null,
  companyId: null,
  fileIds: [],
  brokerType: null,
  brokerId: null,
  score: null,
  properties: {},
  payments: {},
  foreignPayments: [],
  totalAmount: 0,
  unusedAmount: 0,
  currency: 'MNT',
  timeTrack: null,
  relations: [],
  archivedAt: null,
  createdBy: 'user-1',
  updatedBy: null,
  createdAt: now,
  updatedAt: now,
  pipelineId: 'pipe-1',
  boardId: 'board-1',
  stageName: 'Open',
  lines: [],
  ...fields,
});
