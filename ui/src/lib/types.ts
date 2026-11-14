import type { Client } from '@sales/api';

type Output<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;

export type Board = Output<Client['boards']['list']>[number];
export type PipelineDetail = Output<Client['pipelines']['get']>;
export type Stage = Output<Client['stages']['list']>[number];
export type Label = PipelineDetail['labels'][number];
export type Deal = Output<Client['deals']['list']>['items'][number];
export type DealDetail = Output<Client['deals']['get']>;
export type DealLine = DealDetail['lines'][number];
export type Checklist = Output<Client['checklists']['list']>[number];
export type Priority = NonNullable<Deal['priority']>;
export type Probability = Stage['probability'];
export type Pos = Output<Client['pos']['list']>[number];
export type PosDetail = Output<Client['pos']['get']>;
export type PosOrder = Output<Client['posOrders']['list']>['items'][number];
export type PosOrderDetail = Output<Client['posOrders']['get']>;
export type PosCover = Output<Client['posCovers']['get']>;
export type OrderStatus = PosOrder['status'];
export type OrderType = PosOrder['type'];
export type PaymentType = PosDetail['paymentTypes'][number];

/** Most urgent first, as the pickers list them. */
export const PRIORITIES = ['critical', 'high', 'normal', 'low'] satisfies Priority[];

export const PROBABILITIES = [
  '10',
  '20',
  '30',
  '40',
  '50',
  '60',
  '70',
  '80',
  '90',
  'won',
  'lost',
] satisfies Probability[];
