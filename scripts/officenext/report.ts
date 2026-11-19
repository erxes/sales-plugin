import { mkdirSync, writeFileSync } from 'node:fs';
import { SOURCES } from '../../migration/import-map.ts';

/** Up to this many example ids per reason. */
const EXAMPLES = 5;

interface Reasons {
  [reason: string]: { count: number; examples: string[] };
}

interface Entry {
  into: string;
  seen: number;
  copied: number;
  skipped: number;
  reasons: Reasons;
  /** Rows copied with a change worth knowing (a stage it moved to, a value left out). */
  changed: Reasons;
}

const add = (reasons: Reasons, reason: string, id: string) => {
  const entry = (reasons[reason] ??= { count: 0, examples: [] });

  entry.count += 1;

  if (entry.examples.length < EXAMPLES) entry.examples.push(id);
};

/** What the run saw, copied and skipped, per source collection (`erxes.deals`). */
export class Report {
  readonly entries = new Map<string, Entry>();

  constructor() {
    for (const source of SOURCES) {
      this.entry(source.name).into = source.into ?? `not imported: ${source.reason ?? ''}`;
    }
  }

  entry(source: string) {
    let entry = this.entries.get(source);

    if (!entry) {
      entry = { into: '', seen: 0, copied: 0, skipped: 0, reasons: {}, changed: {} };
      this.entries.set(source, entry);
    }

    return entry;
  }

  seen(source: string, count = 1) {
    this.entry(source).seen += count;
  }

  copied(source: string, count = 1) {
    this.entry(source).copied += count;
  }

  skip(source: string, id: string, reason: string) {
    const entry = this.entry(source);

    entry.skipped += 1;
    add(entry.reasons, reason, id);
  }

  changed(source: string, id: string, notes: string[] = []) {
    for (const note of notes) add(this.entry(source).changed, note, id);
  }

  /** Writes `reports/sales-<time>.json` and prints the table. */
  save(meta: Record<string, unknown>) {
    const time = new Date().toISOString().replaceAll(':', '-').replace(/\..+/, '');
    const path = `reports/sales-${time}.json`;

    mkdirSync('reports', { recursive: true });
    writeFileSync(
      path,
      `${JSON.stringify({ ...meta, sources: Object.fromEntries(this.entries) }, null, 2)}\n`,
    );

    const rows = [...this.entries].map(([source, entry]) => ({
      source,
      into: entry.into,
      seen: entry.seen,
      copied: entry.copied,
      skipped: entry.skipped,
    }));

    console.table(rows);

    for (const [source, entry] of this.entries) {
      for (const [label, reasons] of [
        ['skipped', entry.reasons],
        ['changed', entry.changed],
      ] as const) {
        for (const [reason, { count, examples }] of Object.entries(reasons)) {
          if (count > 0)
            console.info(`${source} ${label} ${count}: ${reason} (${examples.join(', ')})`);
        }
      }
    }

    return path;
  }
}
