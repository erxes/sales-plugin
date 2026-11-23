import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';

/** Custom fields members defined on sales' record types in core, per organisation, for `fakeCore`. */
interface FakeField {
  id: string;
  contentType: string;
  type: 'text' | 'number' | 'multiselect';
}

type FieldValue = string | number | boolean | string[];

const orgs = new Map<string, Map<string, FakeField>>();

const fieldsOf = (orgId: string) => {
  let fields = orgs.get(orgId);

  if (!fields) {
    fields = new Map();
    orgs.set(orgId, fields);
  }

  return fields;
};

const fits = (field: FakeField, value: FieldValue) =>
  field.type === 'multiselect'
    ? Array.isArray(value)
    : field.type === 'number'
      ? typeof value === 'number'
      : typeof value === 'string';

const isEmpty = (value: FieldValue) => value === '' || (Array.isArray(value) && value.length === 0);

/** Core's `fields.check`: the patch applied to `current`, each value checked against its field. */
export const fakeFields = (orgId: string) => ({
  check: async (input: {
    contentType: string;
    current: Record<string, FieldValue>;
    patch: Record<string, FieldValue | null>;
  }) => {
    const values = { ...input.current };

    for (const [id, raw] of Object.entries(input.patch)) {
      const field = fieldsOf(orgId).get(id);

      if (field?.contentType !== input.contentType) {
        throw new ORPCError('INVALID_FIELD', { status: 400, message: `No field ${id}` });
      }

      const value = typeof raw === 'string' ? raw.trim() : raw;

      if (value === null || isEmpty(value)) {
        delete values[id];
      } else if (fits(field, value)) {
        values[id] = value;
      } else {
        throw new ORPCError('INVALID_FIELD_VALUE', { status: 400, message: `Bad value for ${id}` });
      }
    }

    return { values };
  },
});

/** Defines a custom field on sales' `contentType` (`sales.deal`), as a member would in core. */
export const addField = (orgId: string, contentType: string, type: FakeField['type'] = 'text') => {
  const field: FakeField = { id: randomUUID(), contentType, type };

  fieldsOf(orgId).set(field.id, field);

  return field;
};
