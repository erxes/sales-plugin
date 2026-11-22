import { z } from 'zod';
import { SCHEDULE_MOMENTS } from '#/db/schema/pricing.ts';
import { CheckInput, LinePricingRow, ScheduleStatusInput } from './schemas.ts';

// What `/pos-client/pricing` takes and answers as JSON: the POS hub parses with these, so each
// shape is written once, here.

/** A purchase on the till, priced as checkout does: what the POS base plans left. */
export const PosCheck = CheckInput.omit({
  prioritizeRule: true,
  branchId: true,
  departmentId: true,
  boardId: true,
  pipelineId: true,
  stageId: true,
});

export const PosScheduleQuery = ScheduleStatusInput.omit({ branchId: true, departmentId: true });

/** `POST /pos-client/pricing`: what the plans take off each line's units, and the units they give. */
export const PosPricing = z.object({ lines: z.array(LinePricingRow) });

const When = z.coerce.date();

/** `POST /pos-client/pricing/schedule`: the scheduled plans for the products, and where each stands. */
export const PosSchedule = z.object({
  plans: z.array(
    z.object({
      planId: z.string(),
      planName: z.string(),
      scheduleMoment: z.enum(SCHEDULE_MOMENTS),
      active: z.boolean(),
      matchedMoment: z.enum(['checkout', 'orderCreated']).nullable(),
      /** The window the purchase matched, or the one open now. */
      window: LinePricingRow.shape.reasons.element.shape.window,
      /** Open now: when its window closes. */
      endsAt: When.nullable(),
      /** The next window start. */
      startsAt: When.nullable(),
      /** A window that closed earlier today. */
      endedAt: When.nullable(),
    }),
  ),
});
