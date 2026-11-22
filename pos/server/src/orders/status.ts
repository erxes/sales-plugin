import type { ClientConfig } from '@sales/api/pos-client';
import type { orders } from '#/db/schema.ts';
import { kitchenScreen } from './screens.ts';

type Status = typeof orders.$inferSelect.status;

interface Step {
  /** The button that saved it, or what happened to it. */
  button: 'order' | 'pay' | 'customer' | 'kitchen' | 'finish' | 'settle';
  isPre: boolean;
  paid: boolean;
  /** A line not yet sent to the kitchen. */
  hasNewItems: boolean;
}

/**
 * The order's status after a step, as the old client decided: a pre-order waits; without a kitchen
 * screen it is complete at once; with one it reaches the kitchen when the screen's rule says so.
 */
export const statusAfter = (
  config: ClientConfig,
  step: Step,
  before?: { status: Status; isPre: boolean; paid: boolean },
): Status => {
  if (step.isPre) return 'pending';

  const kitchen = kitchenScreen(config);

  if (!kitchen.isActive) return 'complete';

  if (before?.status === 'pending' && kitchen.showType === 'paid' && step.paid && !before.isPre) {
    return 'new';
  }

  if (before && ['complete', 'done'].includes(before.status) && step.hasNewItems) return 'reDoing';

  if (before) return before.status;

  if (kitchen.showType === 'click' && step.button !== 'order') return 'complete';

  if (kitchen.showType === 'paid' && !step.paid) return 'pending';

  return 'new';
};
