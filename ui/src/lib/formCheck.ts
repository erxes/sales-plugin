import { toNestErrors } from '@hookform/resolvers';
import type { FieldErrors, FieldValues, Resolver } from 'react-hook-form';
import type { z } from 'zod';

/**
 * A react-hook-form resolver that checks the form's values with `schema` and
 * hands back the values as typed, untouched: the schema names only the rules
 * (required, a pattern, a range), not every field. Each issue lands under the
 * field its path names.
 */
export const checkWith =
  <T extends FieldValues>(schema: z.ZodType): Resolver<T> =>
  async (values, _context, options) => {
    const result = await schema.safeParseAsync(values);

    if (result.success) return { values, errors: {} };

    const errors: FieldErrors = {};

    for (const issue of result.error.issues) {
      const path = issue.path.map(String).join('.');

      errors[path] ??= { type: issue.code, message: issue.message };
    }

    return { values: {}, errors: toNestErrors<T>(errors, options) };
  };
