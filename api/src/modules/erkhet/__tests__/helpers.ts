import { z } from 'zod';
import type { startApp } from '#/test/app.ts';
import { deliverJobs } from '#/test/jobs.ts';
import type { startErkhet } from '#/test/fake-erkhet.ts';
import { clientAs } from '#/test/client.ts';

type App = Awaited<ReturnType<typeof startApp>>;

const post = (app: App, path: string, body: unknown) =>
  fetch(`${app.url}/api${path}`, {
    method: 'POST',
    headers: { authorization: 'Bearer core', 'content-type': 'application/json' },
    body: JSON.stringify(body),
  });

/** Core delivering each Erkhet job the plugin queued, once; the statuses it got back. */
export const runErkhetJobs = (app: App, orgId: string) => deliverJobs(app, orgId, 'erkhet.sync', 2);

/** A core event as core delivers it to `/api/events`. */
export const deliverEvent = (
  app: App,
  orgId: string,
  type: string,
  ids: { entityId?: string; subjectId?: string },
  payload: Record<string, unknown> = {},
) => {
  const at = new Date().toISOString();

  return post(app, '/events', {
    id: crypto.randomUUID(),
    type,
    organizationId: orgId,
    createdAt: at,
    data: {
      id: crypto.randomUUID(),
      source: 'core',
      type,
      version: 1,
      subjectType: ids.subjectId ? (type.includes('company') ? 'company' : 'customer') : null,
      subjectId: ids.subjectId ?? null,
      entityType: ids.entityId ? 'product' : null,
      entityId: ids.entityId ?? null,
      actorType: 'user',
      actorId: 'u1',
      agentKeyId: null,
      payload,
      summary: null,
      link: null,
      occurredAt: at,
      createdAt: at,
    },
  });
};

/** Erkhet connected for the organisation. */
export const connect = async (orgId: string, erkhet: Awaited<ReturnType<typeof startErkhet>>) => {
  const client = clientAs(orgId);

  await client.erkhet.saveSettings({
    url: erkhet.url,
    apiKey: 'key',
    apiSecret: 'secret',
    apiToken: 'token',
    userEmail: 'books@shop.mn',
    costAccount: '6101',
    saleAccount: '5101',
    productCategoryCode: 'GOODS',
    customerCategoryCode: 'PEOPLE',
    companyCategoryCode: 'FIRMS',
  });

  return client;
};

/** The first order Erkhet got in a document. */
export const orderInfo = (payload: Record<string, unknown>) =>
  z.array(z.record(z.string(), z.unknown())).parse(payload.orderInfos)[0];
