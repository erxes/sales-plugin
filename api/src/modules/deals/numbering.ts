import { eq, sql } from 'drizzle-orm';
import { config } from '#/config.ts';
import type { Tx } from '#/db/client.ts';
import { pipelines } from '#/db/schema/pipelines.ts';

const datePart = (date: Date, part: 'year' | 'month' | 'day') =>
  new Intl.DateTimeFormat('en', {
    timeZone: config.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(date)
    .find((piece) => piece.type === part)?.value ?? '';

/** `INV-{year}{month}-` and 42 with size 4 → `INV-202611-0042`. */
export const formatNumber = (format: string, counter: number, size: number, now = new Date()) =>
  format.replaceAll(/\{(year|month|day)\}/g, (_match, part: 'year' | 'month' | 'day') =>
    datePart(now, part),
  ) + String(counter).padStart(size, '0');

/**
 * The next deal number in the pipeline, or null when it doesn't number deals.
 * The counter row is locked by the update, so concurrent deals never share a number.
 */
export const nextNumber = async (tx: Tx, pipelineId: string) => {
  const [counter] = await tx
    .update(pipelines)
    .set({ lastNumber: sql`${pipelines.lastNumber} + 1` })
    .where(eq(pipelines.id, pipelineId))
    .returning({
      format: pipelines.numberFormat,
      size: pipelines.numberSize,
      value: pipelines.lastNumber,
    });

  if (!counter?.format) return null;

  return formatNumber(counter.format, counter.value, counter.size);
};
