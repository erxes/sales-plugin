import { z } from 'zod';

/** How a member left a table's columns: their order, pins, widths and which show. */
const TablePrefs = z.object({
  columnOrder: z.array(z.string()).optional(),
  columnPinning: z
    .object({ left: z.array(z.string()).optional(), right: z.array(z.string()).optional() })
    .optional(),
  columnSizing: z.record(z.string(), z.number()).optional(),
  columnVisibility: z.record(z.string(), z.boolean()).optional(),
});

type TablePrefs = z.infer<typeof TablePrefs>;

const storageKey = (tableId: string) => `erxes_table_prefs_${tableId}`;

export const readTablePrefs = (tableId: string | undefined): TablePrefs => {
  if (!tableId) return {};

  try {
    const stored: unknown = JSON.parse(localStorage.getItem(storageKey(tableId)) ?? '{}');
    const parsed = TablePrefs.safeParse(stored);

    return parsed.success ? parsed.data : {};
  } catch {
    return {};
  }
};

export const writeTablePrefs = (tableId: string | undefined, prefs: TablePrefs) => {
  if (!tableId) return;

  try {
    localStorage.setItem(storageKey(tableId), JSON.stringify(prefs));
  } catch {
    // Without storage the columns keep their layout until the page reloads.
  }
};
