import { currencyDigits } from '@erxes/core-contract';
import { z } from 'zod';

/**
 * Shared parts of the officenext import (`scripts/import-mongo.ts`): the old erxes 3 documents
 * arrive as plain values (ObjectIds as hex strings, dates as `Date`), and each converter in this
 * folder turns one into the row it becomes here, or says why it can't.
 */

/** Kinds of `officenext_import.id_map`, where core writes the old ids it merged into a new row. */
export type MapKind =
  | 'user'
  | 'customer'
  | 'company'
  | 'product'
  | 'product_category'
  | 'unit'
  | 'field';

export interface Context {
  orgId: string;
  /** The organisation's currency in core (ISO 4217). */
  currency: string;
  /** The new id of an old one: the row core merged it into, else the old id itself. */
  mapId: (kind: MapKind, id: string) => string;
}

/** `createdBy` of rows whose old document names nobody. */
export const IMPORTER = 'officenext-import';

/** A converted row with what was changed on the way (`notes`), or why the document was left out. */
export type Converted<R> = { row: R; notes?: string[] } | { skip: string };

/** Trimmed text; empty strings and other types are null. Numbers become their text. */
export const Text = z
  .unknown()
  .optional()
  .transform((value) => {
    if (typeof value === 'number' && Number.isFinite(value)) return String(value);

    if (typeof value !== 'string') return null;

    const trimmed = value.trim();

    return trimmed === '' ? null : trimmed;
  });

/** A document's id (Mongo's `_id`, which the import reads as `id`). Mongo ids never contain `/`, so composite ids join parts with it. */
export const Id = z.union([z.string().trim().min(1), z.number()]).transform(String);

/** An array of ids, without blanks and repeats; anything else is empty. */
export const Ids = z
  .unknown()
  .optional()
  .transform((value) =>
    Array.isArray(value)
      ? [
          ...new Set(
            value.flatMap((item) => (typeof item === 'string' && item.trim() ? [item.trim()] : [])),
          ),
        ]
      : [],
  );

export const When = z
  .unknown()
  .optional()
  .transform((value) => {
    if (!(value instanceof Date) && typeof value !== 'string' && typeof value !== 'number')
      return null;

    const date = new Date(value);

    return Number.isNaN(date.getTime()) ? null : date;
  });

export const Num = z
  .unknown()
  .optional()
  .transform((value) => {
    const number = typeof value === 'string' && value.trim() !== '' ? Number(value) : value;

    return typeof number === 'number' && Number.isFinite(number) ? number : null;
  });

export const Bool = z
  .unknown()
  .optional()
  .transform((value) => value === true);

/** A nested document kept as it is; anything else is null. */
export const Json = z
  .unknown()
  .optional()
  .transform((value) =>
    value !== null && typeof value === 'object' && !Array.isArray(value) && !(value instanceof Date)
      ? Object.fromEntries(Object.entries(value))
      : null,
  );

/** A list of nested documents; non-objects are dropped. */
export const JsonList = z
  .unknown()
  .optional()
  .transform((value) =>
    Array.isArray(value)
      ? value.flatMap((item) => {
          const parsed = Json.parse(item);

          return parsed ? [parsed] : [];
        })
      : [],
  );

/** Whole units of `currency` (₮1,500.5) in its smallest unit (150050), rounded. */
export const toMinor = (amount: number | null, currency: string) =>
  amount === null ? 0 : Math.round(amount * 10 ** currencyDigits(currency));

/** When a 24-hex ObjectId was made; other ids (Meteor's random ones) carry no time. */
const idTime = (id: string) =>
  /^[\da-f]{24}$/i.test(id) ? new Date(Number.parseInt(id.slice(0, 8), 16) * 1000) : null;

/** The first time given, else the id's; undefined lets the column's default stand. */
export const firstTime = (id: string, ...times: (Date | null)[]) =>
  times.find((time) => time !== null) ?? idTime(id) ?? undefined;

export const mapIds = (context: Context, kind: MapKind, ids: string[]) => [
  ...new Set(ids.map((id) => context.mapId(kind, id))),
];

export const mapOne = (context: Context, kind: MapKind, id: string | null) =>
  id === null ? null : context.mapId(kind, id);

/** The first zod issue, as a skip reason. */
export const invalid = (error: z.ZodError) => {
  const [issue] = error.issues;

  return `invalid document: ${issue ? `${issue.path.join('.') || 'document'} ${issue.message}` : error.message}`;
};

/** Keys whose values are credentials, left out wherever settings are copied. */
const SECRET_KEY = /token|secret|password|passwd|apikey|api_key/i;

/** A copy without credential keys, at any depth. */
export const withoutSecrets = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(withoutSecrets);

  if (value === null || typeof value !== 'object' || value instanceof Date) return value;

  return Object.fromEntries(
    Object.entries(value)
      .filter(([key]) => !SECRET_KEY.test(key))
      .map(([key, inner]) => [key, withoutSecrets(inner)]),
  );
};

/** Payment kinds (`[{ type, title, icon }]`) without the old `_id` and `config`. */
export const paymentTypesOf = (list: Record<string, unknown>[]) =>
  list.flatMap((payment) => {
    const type = Text.parse(payment.type);

    return type
      ? [
          {
            type,
            title: Text.parse(payment.title) ?? type,
            icon: Text.parse(payment.icon) ?? undefined,
          },
        ]
      : [];
  });
