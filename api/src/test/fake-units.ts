import { randomUUID } from 'node:crypto';
import type { Unit, UnitKind } from '@erxes/core-contract';
import { ORPCError } from '@orpc/server';

/** Core's branches and departments in memory, per organisation, for `fakeCore`. */
interface OrgUnits {
  /** In the order added: parents first. */
  units: Map<string, Unit>;
  /** Every `units.import` the plugin made, oldest first. */
  imports: ImportedUnit[][];
}

interface ImportedUnit {
  id: string;
  kind: UnitKind;
  name: string;
  code?: string | null;
  parentId?: string | null;
  supervisorId?: string | null;
  memberIds: string[];
}

type UnitFields = Partial<Omit<Unit, 'id' | 'kind' | 'path' | 'createdAt' | 'updatedAt'>> & {
  id?: string;
  kind: UnitKind;
  name: string;
};

const orgs = new Map<string, OrgUnits>();

const dataOf = (orgId: string) => {
  let data = orgs.get(orgId);

  if (!data) {
    data = { units: new Map(), imports: [] };
    orgs.set(orgId, data);
  }

  return data;
};

const now = () => new Date().toISOString();

const pathOf = (data: OrgUnits, id: string, parentId: string | null) =>
  `${parentId ? (data.units.get(parentId)?.path ?? '/') : '/'}${id}/`;

const putUnit = (data: OrgUnits, { id = randomUUID(), ...fields }: UnitFields) => {
  const parentId = fields.parentId ?? null;

  const unit: Unit = {
    code: null,
    supervisorId: null,
    description: null,
    address: null,
    phone: null,
    email: null,
    memberIds: [],
    ...fields,
    id,
    // Core gives each kind a default unit type; the fake names one per kind.
    typeId: fields.typeId ?? `${fields.kind}-default`,
    parentId,
    path: pathOf(data, id, parentId),
    createdAt: now(),
    updatedAt: now(),
  };

  data.units.set(id, unit);

  return unit;
};

const lower = (value: string | null | undefined) => value?.trim().toLowerCase() ?? null;

/** Core's merge: the same id, or the same kind and code, or the same kind, name and parent. */
const sameUnit = (data: OrgUnits, unit: ImportedUnit, parentId: string | null) => {
  const known = [...data.units.values()];

  return (
    known.find((other) => other.id === unit.id) ??
    known.find(
      (other) =>
        other.kind === unit.kind &&
        (unit.code
          ? lower(other.code) === lower(unit.code)
          : lower(other.name) === lower(unit.name) && other.parentId === parentId),
    )
  );
};

/** Places one imported unit, its parent already placed; the id it is now. */
const importOne = (data: OrgUnits, ids: Record<string, string>, unit: ImportedUnit) => {
  const mapped = unit.parentId ? (ids[unit.parentId] ?? unit.parentId) : null;
  const parent = mapped ? data.units.get(mapped) : undefined;
  const parentId = parent?.kind === unit.kind ? parent.id : null;
  const match = sameUnit(data, unit, parentId);

  if (match) {
    const memberIds = [...new Set([...match.memberIds, ...unit.memberIds])];

    data.units.set(match.id, { ...match, memberIds });

    return match.id;
  }

  return putUnit(data, { ...unit, parentId, memberIds: [...new Set(unit.memberIds)] }).id;
};

/** What the plugin calls as `core.forOrg(orgId).units`. */
export const fakeUnits = (orgId: string) => {
  const data = dataOf(orgId);

  return {
    list: async ({ kind }: { kind?: UnitKind }) => ({
      data: [...data.units.values()].filter((unit) => !kind || unit.kind === kind),
    }),
    get: async ({ id }: { id: string }) => {
      const unit = data.units.get(id);

      if (!unit) throw new ORPCError('NOT_FOUND', { status: 404 });

      return unit;
    },
    /** As core's: given in any order, placed parents first, merged where one is already there. */
    import: async (input: { units: ImportedUnit[] }) => {
      data.imports.push(input.units);

      const ids: Record<string, string> = {};
      const pending = [...input.units];

      while (pending.length) {
        const ready = pending.findIndex(
          (unit) => !pending.some((other) => other.id === unit.parentId),
        );

        const [unit] = pending.splice(Math.max(ready, 0), 1);

        if (unit) ids[unit.id] = importOne(data, ids, unit);
      }

      return { ids, skippedMembers: 0 };
    },
  };
};

/** Adds a branch or department in core, as an admin would at `/settings/structure`. */
export const addUnit = (orgId: string, fields: UnitFields) => putUnit(dataOf(orgId), fields);

/** Changes a unit in core; a new parent moves it. */
export const editUnit = (orgId: string, id: string, fields: Partial<UnitFields>) => {
  const data = dataOf(orgId);
  const unit = data.units.get(id);

  if (!unit) throw new Error(`no unit ${id}`);

  const parentId = fields.parentId === undefined ? unit.parentId : fields.parentId;

  data.units.set(id, { ...unit, ...fields, id, parentId, path: pathOf(data, id, parentId) });
};

/** Deletes a unit in core; the units under it move up to its parent, as core does. */
export const removeUnit = (orgId: string, id: string) => {
  const data = dataOf(orgId);
  const unit = data.units.get(id);

  if (!unit) throw new Error(`no unit ${id}`);

  data.units.delete(id);

  for (const child of data.units.values()) {
    if (child.parentId === id) editUnit(orgId, child.id, { parentId: unit.parentId });
  }
};

/** Every `units.import` the plugin sent, oldest first. */
export const unitImports = (orgId: string) => dataOf(orgId).imports;
