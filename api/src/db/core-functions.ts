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
  /** The record it is about: `deal` and its id. */
  entityType?: string;
  entityId?: string;
}

export const publishEvent = async (tx: Tx, event: EventInput) => {
  const notify = event.notify?.userIds.length ? JSON.stringify(event.notify) : null;

  await tx.execute(sql`
    select core_publish_event(
      p_org_id => current_setting('app.org_id'),
      p_source => ${PLUGIN},
      p_type => ${event.type},
      p_payload => ${JSON.stringify(event.payload)}::jsonb,
      p_subject_type => ${event.subjectType ?? null},
      p_subject_id => ${event.subjectId ?? null},
      p_summary => ${event.summary ?? null},
      p_link => ${event.link ?? null},
      p_notify => ${notify}::jsonb,
      p_dedupe_key => ${event.dedupeKey ?? null},
      p_actor_user_id => ${event.actorUserId ?? null},
      p_entity_type => ${event.entityType ?? null},
      p_entity_id => ${event.entityId ?? null}
    )
  `);
};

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
