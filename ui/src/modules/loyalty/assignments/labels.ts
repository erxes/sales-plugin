import type { Client } from '@sales/api';
import { useTranslation } from 'react-i18next';

type Output<T extends (...args: never[]) => unknown> = Awaited<ReturnType<T>>;

export type Assignment = Output<Client['loyaltyAssignments']['get']>;

export type AssignmentRun = Output<Client['loyaltyAssignments']['runs']>['items'][number];

export type AssignmentAward = Output<Client['loyaltyAssignments']['awards']>['items'][number];

export const ASSIGNMENT_STATUSES = [
  'draft',
  'active',
  'done',
  'archived',
] as const satisfies Assignment['status'][];

export const ASSIGNMENT_REWARDS = [
  'points',
  'coupon',
  'voucher',
  'tier',
] as const satisfies Assignment['reward'][];

/** What team members may get: they hold no points or tiers in core's programmes. */
export const TEAM_REWARDS: Assignment['reward'][] = ['coupon', 'voucher'];

export const ASSIGNMENT_AUDIENCES = [
  'segment',
  'owners',
] as const satisfies Assignment['audience'][];

export const ASSIGNMENT_SCHEDULES = ['once', 'daily'] as const satisfies Assignment['schedule'][];

export const AWARD_STATUSES = [
  'awarded',
  'skipped',
  'failed',
] as const satisfies AssignmentAward['status'][];

/** A draft that has run was paused: made active again, it carries on where it stopped. */
export const isPaused = (assignment: Pick<Assignment, 'status' | 'lastRunAt'>) =>
  assignment.status === 'draft' && assignment.lastRunAt !== null;

/** The words for the assignment values the API names. */
export const useAssignmentLabels = () => {
  const { t } = useTranslation('sales');

  return {
    status: {
      draft: t('draft', 'Draft'),
      active: t('active', 'Active'),
      done: t('assignment-done', 'Done'),
      archived: t('archived', 'Archived'),
    } satisfies Record<Assignment['status'], string>,
    paused: t('paused', 'Paused'),
    reward: {
      points: t('points', 'Points'),
      coupon: t('coupon', 'Coupon'),
      voucher: t('voucher', 'Voucher'),
      tier: t('tier', 'Tier'),
    } satisfies Record<Assignment['reward'], string>,
    audience: {
      segment: t('assignment-segment', 'The members of a segment'),
      owners: t('assignment-picked', 'Picked ones'),
    } satisfies Record<Assignment['audience'], string>,
    schedule: {
      once: t('assignment-once', 'Once'),
      daily: t('assignment-daily', 'Every day'),
    } satisfies Record<Assignment['schedule'], string>,
    award: {
      awarded: t('award-given', 'Given'),
      skipped: t('award-skipped', 'Skipped'),
      failed: t('run-failed', 'Failed'),
    } satisfies Record<AssignmentAward['status'], string>,
    run: {
      running: t('run-running', 'Running'),
      done: t('run-done', 'Done'),
      failed: t('run-failed', 'Failed'),
    } satisfies Record<AssignmentRun['status'], string>,
  };
};
