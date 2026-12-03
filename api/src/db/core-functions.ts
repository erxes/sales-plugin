import { sql } from 'drizzle-orm';
import { PLUGIN } from '#/config.ts';
import type { Tx } from './client.ts';

// Core's functions for plugins in the shared database. They run in the
// plugin's own transaction, so an event or audit entry exists only if the
// change commits.

export interface EventInput {
  type: string;
  payload: Record<string, unknown>;
  /** The customer or company it is about: it then shows on that record's timeline. */
  subjectType?: 'customer' | 'company' | null;
  subjectId?: string | null;
  summary?: string;
  link?: string;
  /** Team members to notify; the event type is the notification kind. */
  notify?: { userIds: string[]; title: string; body?: string; link?: string };
  dedupeKey?: string;
  actorUserId?: string;
  agentKeyId?: string;
  /** The record it is about: `deal` and its id. */
  entityType?: string;
  entityId?: string;
}

/** Publishes the events in the order given, in one statement. */
export const publishEvents = async (tx: Tx, events: EventInput[]) => {
  if (!events.length) return;

  const rows = events.map((event) => ({
    ...event,
    notify: event.notify?.userIds.length ? event.notify : null,
  }));

  await tx.execute(sql`
    select core_publish_event(
      p_org_id => current_setting('app.org_id'),
      p_source => ${PLUGIN},
      p_type => e->>'type',
      p_payload => e->'payload',
      p_subject_type => e->>'subjectType',
      p_subject_id => e->>'subjectId',
      p_summary => e->>'summary',
      p_link => e->>'link',
      p_notify => nullif(e->'notify', 'null'::jsonb),
      p_dedupe_key => e->>'dedupeKey',
      p_actor_user_id => e->>'actorUserId',
      p_entity_type => e->>'entityType',
      p_entity_id => e->>'entityId',
      p_agent_key_id => e->>'agentKeyId'
    )
    from jsonb_array_elements(${JSON.stringify(rows)}::jsonb) with ordinality as events(e, n)
    order by n
  `);
};

export const publishEvent = (tx: Tx, event: EventInput) => publishEvents(tx, [event]);

export interface AuditEntry {
  /** `deal.removed`; recorded as `sales.deal.removed`. */
  action: string;
  targetType: string;
  targetId: string;
  label: string;
  changes?: Record<string, unknown>;
}

/** Writes to core's audit log in the caller's transaction. */
export const audit = async (tx: Tx, userId: string, entry: AuditEntry) => {
  await tx.execute(sql`select core_record_audit(
    current_setting('app.org_id'), ${PLUGIN}, ${`${PLUGIN}.${entry.action}`}, ${userId},
    ${entry.targetType}, ${entry.targetId}, ${entry.label},
    ${entry.changes ? JSON.stringify(entry.changes) : null}::jsonb)`);
};

/** The event subject of a record that may belong to a customer or company, to spread into an event. */
export const subjectOf = (record: { customerId: string | null; companyId: string | null }) => {
  if (record.customerId) return { subjectType: 'customer' as const, subjectId: record.customerId };

  if (record.companyId) return { subjectType: 'company' as const, subjectId: record.companyId };

  return { subjectType: null, subjectId: null };
};
