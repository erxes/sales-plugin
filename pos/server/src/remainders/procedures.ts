import { PosRemainders } from '@sales/api/pos-client';
import { createSelectSchema } from 'drizzle-zod';
import { z } from 'zod';
import { remainders } from '#/db/schema.ts';
import { tillProcedure } from '#/orders/orders.ts';
import { refetchRemainders, stockOf } from './remainders.ts';

const RemainderRow = createSelectSchema(remainders, {
  places: PosRemainders.shape.remainders.element.shape.remainders,
}).omit({ posId: true });

/** The POS's stock as the hub keeps it. */
const list = tillProcedure
  .output(z.array(RemainderRow))
  .handler(async ({ context: { till } }) =>
    [...(await stockOf(till.posId)).values()].map(({ posId: _posId, ...row }) => row),
  );

/** Fetches the menu's stock from Erkhet again. */
const refetch = tillProcedure
  .output(z.object({ count: z.int().min(0), fetchedAt: z.date() }))
  .handler(({ context: { till } }) => refetchRemainders(till));

export const remainderProcedures = { list, refetch };
