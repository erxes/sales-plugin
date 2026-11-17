import { randomUUID } from 'node:crypto';
import type { AnyProcedure } from '@orpc/server';
import { z } from 'zod';

/** The parts of a JSON schema a generated input follows. */
type Json = {
  type?: string | string[] | undefined;
  properties?: Record<string, Json> | undefined;
  required?: string[] | undefined;
  items?: Json | undefined;
  anyOf?: Json[] | undefined;
  oneOf?: Json[] | undefined;
  allOf?: Json[] | undefined;
  enum?: unknown[] | undefined;
  const?: unknown;
  format?: string | undefined;
  pattern?: string | undefined;
  minLength?: number | undefined;
  maxLength?: number | undefined;
  minimum?: number | undefined;
  minItems?: number | undefined;
};

const JsonSchema: z.ZodType<Json> = z.lazy(() =>
  z.object({
    type: z.union([z.string(), z.array(z.string())]).optional(),
    properties: z.record(z.string(), JsonSchema).optional(),
    required: z.array(z.string()).optional(),
    items: JsonSchema.optional(),
    anyOf: z.array(JsonSchema).optional(),
    oneOf: z.array(JsonSchema).optional(),
    allOf: z.array(JsonSchema).optional(),
    enum: z.array(z.unknown()).optional(),
    const: z.unknown().optional(),
    format: z.string().optional(),
    pattern: z.string().optional(),
    minLength: z.number().optional(),
    maxLength: z.number().optional(),
    minimum: z.number().optional(),
    minItems: z.number().optional(),
  }),
);

/** How a generated input fills its fields. */
type Fill = 'required' | 'all' | 'nulls' | 'blank';

const FILLS: Fill[] = ['required', 'all', 'nulls', 'blank'];

/** The records an organisation has, by kind. */
export type Seeded = Record<string, string>;

/** Which kind of record an id field names, from its name and its object's; null for none. */
const kindOf = (field: string, parent: string, path: string): string | null => {
  const [group = '', name = ''] = path.split('.');

  if (field === 'id' || field === 'ids') {
    if (parent === 'stages') return 'stage';

    if (parent === 'lines') return 'line';

    if (group === 'checklists') return /item/i.test(name) ? 'checklistItem' : 'checklist';

    if (group === 'ebarimt') return /stage/i.test(name) ? 'stage' : 'receipt';

    if (group === 'erkhet') {
      return /pos/i.test(name) ? 'pos' : /stage/i.test(name) ? 'stage' : 'log';
    }

    return (
      {
        boards: 'board',
        pipelines: 'pipeline',
        stages: 'stage',
        labels: 'label',
        deals: 'deal',
        dealLines: 'line',
        places: 'stage',
        pos: 'pos',
        posOrders: 'order',
        posCovers: 'cover',
        ebarimtRules: 'rule',
        ebarimtGroups: 'group',
      }[group] ?? null
    );
  }

  if (field === 'dependsOn') return 'deal';

  if (!/Ids?$/.test(field)) return null;

  const rules: [RegExp, string][] = [
    [/^subProduct/, 'otherProduct'],
    [/product/i, 'product'],
    [/categor/i, 'category'],
    [/^stage/, 'stage'],
    [/^pipeline/, 'pipeline'],
    [/^board/, 'board'],
    [/^(deal|before|parent|content)Ids?$/, 'deal'],
    [/^customer/, 'customer'],
    [/^company/, 'company'],
    [/branch/i, 'branch'],
    [/department/i, 'department'],
    [/^label/, 'label'],
    [/^checklist/, 'checklist'],
    [/^pos/, 'pos'],
    [/^order/, 'order'],
    [/^rule/, 'rule'],
    [/user|member|admin|cashier|broker/i, 'user'],
  ];

  return rules.find(([pattern]) => pattern.test(field))?.[1] ?? null;
};

const stringFor = (schema: Json) => {
  if (schema.format === 'date-time') return new Date('2026-02-28T23:59:59Z').toISOString();

  if (schema.format === 'date') return '2026-02-28';

  if (schema.format === 'email') return 'nobody@example.com';

  if (schema.format === 'uri') return 'https://example.com';

  if (schema.pattern?.includes('#')) return '#3b82f6';

  const digits = /^\^\\d\{(\d+)/.exec(schema.pattern ?? '');

  if (digits) return '1'.repeat(Number(digits[1]));

  return randomUUID().slice(0, Math.max(schema.maxLength ?? 36, schema.minLength ?? 1));
};

/** Where a value goes: the procedure, the field and the field's object. */
type At = { fill: Fill; ids: Seeded; path: string; field: string; parent: string };

/** A value that fits `schema`, naming the `ids` records where a field names one. */
const valueOf = (schema: Json, at: At): unknown => {
  if (schema.const !== undefined) return schema.const;

  if (schema.enum) return schema.enum[0];

  const options = schema.anyOf ?? schema.oneOf;

  if (options) {
    if (at.fill === 'nulls' && options.some((option) => option.type === 'null')) return null;

    return valueOf(options.find((option) => option.type !== 'null') ?? {}, at);
  }

  if (schema.allOf) {
    return valueOf(
      JsonSchema.parse(Object.fromEntries(schema.allOf.flatMap((part) => Object.entries(part)))),
      at,
    );
  }

  const types = Array.isArray(schema.type) ? schema.type : [schema.type];

  if (at.fill === 'nulls' && types.includes('null')) return null;

  const kind = kindOf(at.field, at.parent, at.path);

  switch (types.find((type) => type !== 'null')) {
    case 'object': {
      const required = new Set(schema.required);

      return Object.fromEntries(
        Object.entries(schema.properties ?? {})
          .filter(([key]) => at.fill !== 'required' || required.has(key))
          .map(([key, property]) => [
            key,
            valueOf(property, { ...at, field: key, parent: at.field }),
          ]),
      );
    }

    case 'array': {
      const length = Math.max(
        schema.minItems ?? 0,
        at.fill === 'all' || at.fill === 'nulls' ? 1 : 0,
      );

      return Array.from({ length }, () => valueOf(schema.items ?? {}, at));
    }

    case 'string':
      return (kind && at.ids[kind]) ?? stringFor(schema);
    case 'integer':
    case 'number':
      return at.fill === 'blank'
        ? Math.max(0, schema.minimum ?? 0)
        : Math.max(1, schema.minimum ?? 0);
    case 'boolean':
      return at.fill !== 'blank';
    default:
      // A date a JSON schema can't hold: the last moment of a leap-year February in Ulaanbaatar.
      return /date|At$/i.test(at.field) ? '2028-02-29T15:59:59.999Z' : undefined;
  }
};

/**
 * Inputs for the procedure at `path`: none, an empty object, and four that fit its schema
 * (required fields only, every field, nulls where allowed, and blanks). Id fields name the
 * `ids` records of their kind, or records that don't exist.
 */
export const inputsFor = (procedure: AnyProcedure, ids: Seeded, path: string) => {
  const schema: unknown = procedure['~orpc'].inputSchema;

  if (!(schema instanceof z.ZodType)) return [undefined];

  const json = JsonSchema.parse(z.toJSONSchema(schema, { io: 'input', unrepresentable: 'any' }));

  return [
    undefined,
    {},
    ...FILLS.map((fill) => valueOf(json, { fill, ids, path, field: '', parent: '' })),
  ];
};
