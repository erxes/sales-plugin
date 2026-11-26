import { useSearchParams } from 'react-router';
import type { z } from 'zod';

type Draft = { search: string; params: URLSearchParams };

// React Router builds each setSearchParams on the search it rendered with, so two sets in one
// handler would drop the first. Sets in the same tick share this draft instead.
let draft: Draft | null = null;

const draftFor = (search: string) => {
  if (draft && draft.search === search) return draft;

  const next = { search, params: new URLSearchParams(search) };

  draft = next;
  queueMicrotask(() => {
    if (draft === next) draft = null;
  });

  return next;
};

/** What a URL value reads as for `schema`: the text itself, else its JSON, if either passes. */
const readValue = (raw: string | null, schema: z.ZodType): unknown => {
  if (raw === null || raw === '') return undefined;

  if (schema.safeParse(raw).success) return raw;

  try {
    const json: unknown = JSON.parse(raw);

    return schema.safeParse(json).success ? json : undefined;
  } catch {
    return undefined;
  }
};

const writeValue = (value: unknown) => (typeof value === 'string' ? value : JSON.stringify(value));

const useSearchDraft = () => {
  const [searchParams, setSearchParams] = useSearchParams();
  const search = searchParams.toString();

  const update = (values: Readonly<Record<string, unknown>>, replace: boolean) => {
    const current = draftFor(search);
    const next = new URLSearchParams(current.params);

    for (const [key, value] of Object.entries(values)) {
      if (value === null || value === undefined) next.delete(key);
      else next.set(key, writeValue(value));
    }

    if (next.toString() === current.params.toString()) return;

    current.params = next;
    setSearchParams(next, { replace, preventScrollReset: true });
  };

  return { searchParams, update };
};

/** One URL query value, parsed with `schema`; null when it is missing or does not parse. */
export const useQueryState = <T>(key: string, schema: z.ZodType<T>) => {
  const { searchParams, update } = useSearchDraft();
  const parsed = schema.safeParse(readValue(searchParams.get(key), schema));
  const value = parsed.success ? parsed.data : null;

  const setValue = (next: T | null) => update({ [key]: next }, false);

  return [value, setValue] as const;
};

type QueryValues<Fields extends Record<string, z.ZodType>> = {
  [K in keyof Fields]?: z.output<Fields[K]> | null;
};

/**
 * The URL query values `schema` names, each parsed with its field: a value missing or not parsing
 * is left out. Setting replaces the history entry, and null removes a value.
 */
export const useMultiQueryState = <Fields extends Record<string, z.ZodType>>(
  schema: z.ZodObject<Fields>,
) => {
  const { searchParams, update } = useSearchDraft();
  const fields: Readonly<Record<string, z.ZodType>> = schema.shape;
  const input: Record<string, unknown> = {};

  for (const [key, field] of Object.entries(fields)) {
    const value = readValue(searchParams.get(key), field);

    if (value !== undefined) input[key] = value;
  }

  const values = schema.partial().parse(input);

  const setValues = (next: QueryValues<Fields>) => {
    const changes: Readonly<Record<string, unknown>> = next;

    update(changes, true);
  };

  return [values, setValues] as const;
};
