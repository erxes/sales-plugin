import { randomUUID } from 'node:crypto';
import { ORPCError } from '@orpc/server';
import { OBJECTS } from '#/fields.ts';

/** Data Extensions fields members defined on sales' record types in core, per organisation. */
interface FakeField {
  id: string;
  recordType: string;
  type: 'text' | 'number' | 'multiSelect';
  required: boolean;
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
  field.type === 'multiSelect'
    ? Array.isArray(value)
    : field.type === 'number'
      ? typeof value === 'number'
      : typeof value === 'string';

const isEmpty = (value: FieldValue) => value === '' || (Array.isArray(value) && value.length === 0);

const invalid = (ids: string[]) =>
  new ORPCError('INVALID_INPUT', {
    status: 400,
    message: 'Some values are not valid',
    data: { issues: ids.map((id) => ({ path: ['patch', id], message: 'Not valid' })) },
  });

/**
 * Core's `dataValues.check`: the patch applied to `current`, each value checked against its
 * field; keys of `current` that are no field's stay. Only the manifest's `objects` take fields.
 */
export const fakeDataValues = (orgId: string) => ({
  check: async (input: {
    recordType: string;
    current: Record<string, FieldValue>;
    patch: Record<string, FieldValue | null>;
    create?: boolean;
  }) => {
    if (!OBJECTS.some((object) => object.type === input.recordType)) {
      throw new ORPCError('INVALID_REFERENCE', { status: 400 });
    }

    const values = { ...input.current };
    const refused: string[] = [];

    for (const [id, raw] of Object.entries(input.patch)) {
      const field = fieldsOf(orgId).get(id);
      const value = typeof raw === 'string' ? raw.trim() : raw;

      if (field?.recordType !== input.recordType) refused.push(id);
      else if (value === null || isEmpty(value)) delete values[id];
      else if (fits(field, value)) values[id] = value;
      else refused.push(id);
    }

    for (const field of fieldsOf(orgId).values()) {
      if (input.create && field.required && field.recordType === input.recordType) {
        if (values[field.id] === undefined) refused.push(field.id);
      }
    }

    if (refused.length) throw invalid(refused);

    return { values };
  },
});

/** Defines a field on one of sales' record types (`sales.deal`), as a member would in core. */
export const addField = (
  orgId: string,
  recordType: string,
  type: FakeField['type'] = 'text',
  { required = false } = {},
) => {
  const field: FakeField = { id: randomUUID(), recordType, type, required };

  fieldsOf(orgId).set(field.id, field);

  return field;
};
