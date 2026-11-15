import { TIMELINES } from '#/core.ts';

// POS orders and cash-ups name themselves as an event's entity, so their events belong on their
// timelines, and link to their own pages.

/** An event about the POS order `id`. */
export const orderEntity = (id: string) => ({
  entityType: TIMELINES.posOrder,
  entityId: id,
  link: `/sales/pos/order/${id}`,
});

/** An event about the cash-up `id`. */
export const coverEntity = (id: string) => ({
  entityType: TIMELINES.posCover,
  entityId: id,
  link: `/sales/pos/cover/${id}`,
});
