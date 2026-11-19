import { type Context, Text } from './common.ts';

/** A value worth keeping: not blank, not an empty list. */
const hasValue = (value: unknown) =>
  value !== null &&
  value !== undefined &&
  !(typeof value === 'string' && value.trim() === '') &&
  !(Array.isArray(value) && value.length === 0);

/**
 * A deal's custom field values by field id, as `sales_deals.properties` keeps them. erxes 3.4
 * kept them in `propertiesData` (by field id) and older deals in `customFieldsData`
 * (`[{ field, value }]`); the newer store wins where both have a field. Field ids go
 * through the id map, in case core merged the field into another.
 */
export const convertProperties = (
  propertiesData: Record<string, unknown> | null,
  customFieldsData: Record<string, unknown>[],
  context: Context,
) => {
  const properties: Record<string, unknown> = {};

  for (const item of customFieldsData) {
    const field = Text.parse(item.field);

    if (field && hasValue(item.value)) properties[context.mapId('field', field)] = item.value;
  }

  for (const [field, value] of Object.entries(propertiesData ?? {})) {
    if (field.trim() && hasValue(value)) properties[context.mapId('field', field.trim())] = value;
  }

  return properties;
};
