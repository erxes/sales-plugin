import type { ConditionGroup, ConditionRule } from '@erxes/core-contract';
import {
  compileColumn,
  compileGroup,
  type FilterColumn,
  invalidFilter,
  list,
  text,
} from '@erxes/plugin-sdk/filter';
import { type SQL, sql } from 'drizzle-orm';
import { subteams } from '#/modules/teams/teams.service.ts';

/**
 * A field a list's filter bar narrows by, compiled by core's `compileColumn`. A `teams` field
 * holds branch or department ids: a rule's team stands for it and every team under it.
 */
export type ListField = FilterColumn & { teams?: true };

export type ListFields = Record<`subject.${string}`, ListField>;

/** "Is" and "is any of" a team: in it or under it; their negations: in none of them. */
const TEAM_OPS: Partial<Record<ConditionRule['op'], 'in' | 'not_in'>> = {
  eq: 'in',
  contains: 'in',
  in: 'in',
  neq: 'not_in',
  not_contains: 'not_in',
  not_in: 'not_in',
};

const teamRule = (field: ListField, path: string, rule: ConditionRule) => {
  const op = TEAM_OPS[rule.op];

  if (!op) return compileColumn(field, path, rule);

  const ids = rule.op === 'in' || rule.op === 'not_in' ? list(rule.value) : [text(rule.value)];
  const picked = sql`array${subteams(ids)}`;
  const holds = field.array ? sql`${field.expr} && ${picked}` : sql`${field.expr} = any(${picked})`;

  return op === 'in' ? holds : sql`(${field.expr} is null or not ${holds})`;
};

/**
 * The filter bar's conditions as one SQL condition, or undefined without rules. A path the list
 * lacks, or an operator or value its field can't take, is core's 400 `INVALID_FILTER`.
 */
export const compileListFilter = (
  fields: ListFields,
  filter: ConditionGroup | undefined,
  me: string,
): SQL | undefined =>
  filter
    ? compileGroup(filter, (rule) => {
        const field = new Map<string, ListField>(Object.entries(fields)).get(rule.path);

        if (!field) throw invalidFilter(`Unknown field: ${rule.path}`);

        if (rule.where) throw invalidFilter(`${rule.path} has no related records to narrow`);

        return field.teams
          ? teamRule(field, rule.path, rule)
          : compileColumn(field, rule.path, rule, { me });
      })
    : undefined;
