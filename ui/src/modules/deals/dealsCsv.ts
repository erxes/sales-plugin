import Papa from 'papaparse';
import type { Client } from '@sales/api';
import { type Priority, PRIORITIES } from '~/lib/types.ts';

type ImportInput = Parameters<Client['deals']['import']>[0];

export type ImportRow = ImportInput['rows'][number];

/** The columns an import reads, by the headers an export writes (and a few others). */
const HEADERS = {
  name: ['name', 'deal', 'deal name', 'нэр'],
  stageName: ['stage', 'үе шат'],
  description: ['description', 'тайлбар'],
  priority: ['priority', 'зэрэглэл'],
  startDate: ['start date', 'start', 'эхлэх огноо'],
  closeDate: ['close date', 'close', 'due date', 'хаах огноо'],
  assignees: ['assignees', 'assigned', 'хариуцагч'],
  labels: ['labels', 'шошго'],
  customerName: ['customer', 'customer name', 'харилцагч'],
  customerEmail: ['customer email', 'email', 'и-мэйл'],
  customerPhone: ['customer phone', 'phone', 'утас'],
} as const;

type Column = keyof typeof HEADERS;

const isPriority = (text: string): text is Priority => PRIORITIES.some((each) => each === text);

const columnOf = (header: string) => {
  const wanted = header.trim().toLowerCase();

  return Object.entries(HEADERS).find(([, aliases]) =>
    aliases.some((alias) => alias === wanted),
  )?.[0];
};

const list = (text: string | undefined) =>
  (text ?? '')
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);

const dateOf = (text: string | undefined) => {
  if (!text?.trim()) return undefined;

  const date = new Date(text.trim());

  return Number.isNaN(date.getTime()) ? undefined : date;
};

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/**
 * The rows of a CSV file as the import takes them. Assignees are team members' emails or
 * names (`members` maps both, lower case, to ids); unknown ones are left out. `line` is the
 * row's number in the file, the header being 1.
 */
export const readImport = (text: string, members: Map<string, string>) => {
  const parsed = Papa.parse<Record<string, string>>(text.replace(/^﻿/, ''), {
    header: true,
    skipEmptyLines: 'greedy',
    transformHeader: (header) => columnOf(header) ?? header,
  });

  const rows: ImportRow[] = [];
  const skipped: { line: number; message: string }[] = [];

  parsed.data.forEach((record, index) => {
    const line = index + 2;
    const get = (column: Column) => unescapeFormula(record[column]?.trim() ?? '') || undefined;
    const name = get('name');

    if (!name) {
      skipped.push({ line, message: 'No name' });

      return;
    }

    const priority = get('priority')?.toLowerCase();
    const email = get('customerEmail');

    rows.push({
      line,
      name: name.slice(0, 200),
      stageName: get('stageName'),
      description: textHtml(get('description')),
      priority: priority && isPriority(priority) ? priority : undefined,
      startDate: dateOf(get('startDate')),
      closeDate: dateOf(get('closeDate')),
      assignedUserIds: list(get('assignees')).flatMap(
        (who) => members.get(who.toLowerCase()) ?? [],
      ),
      labelNames: list(get('labels')).slice(0, 20),
      customerEmail: email && EMAIL.test(email) ? email : undefined,
      customerPhone: get('customerPhone'),
      customerName: get('customerName'),
    });
  });

  return { rows, skipped, headers: parsed.meta.fields ?? [] };
};

/**
 * A spreadsheet of rows, CSV with a byte-order mark so Excel reads it as UTF-8. A cell that
 * starts like a formula (`=`, `+`, `-`, `@`) gets a leading `'` so a spreadsheet shows it as
 * text; `readImport` takes it off again.
 */
export const toCsv = (rows: Record<string, string | number>[]) =>
  `﻿${Papa.unparse(rows, { newline: '\r\n', escapeFormulae: true })}`;

/** A cell `toCsv` guarded against formulas, as it was. */
const unescapeFormula = (text: string) => (/^'[=+\-@\t\r]/.test(text) ? text.slice(1) : text);

const ENTITIES: Record<string, string> = {
  amp: '&',
  lt: '<',
  gt: '>',
  quot: '"',
  apos: "'",
  nbsp: ' ',
};

const entity = (whole: string, name: string) => {
  const code = /^#x/i.test(name)
    ? Number.parseInt(name.slice(2), 16)
    : name.startsWith('#')
      ? Number(name.slice(1))
      : Number.NaN;

  return Number.isNaN(code) ? (ENTITIES[name.toLowerCase()] ?? whole) : String.fromCodePoint(code);
};

/** A deal's description (the editor's HTML) as the text it shows, a line per paragraph. */
export const htmlText = (html: string) =>
  html
    .replaceAll(/<br\s*\/?>/gi, '\n')
    .replaceAll(/<\/(p|div|li|h[1-6]|blockquote|pre|tr)>/gi, '\n')
    .replaceAll(/<[^>]*>/g, '')
    .replaceAll(/&(#x[\da-f]+|#\d+|[a-z]+);/gi, entity)
    .replaceAll(/\n{3,}/g, '\n\n')
    .trim();

const escapeHtml = (text: string) =>
  text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

/** A file's description as the editor's HTML, a paragraph per line so the lines survive. */
export const textHtml = (text: string | undefined) =>
  text
    ?.split(/\r?\n/)
    .map((line) => `<p>${escapeHtml(line)}</p>`)
    .join('');

/** Saves the text as a file in the browser's downloads. */
export const download = (name: string, text: string) => {
  const url = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  const link = document.createElement('a');

  link.href = url;
  link.download = name;
  link.click();
  URL.revokeObjectURL(url);
};
