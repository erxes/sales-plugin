import type { DeliveredEvent } from '@erxes/plugin-sdk';
import { ORPCError } from '@orpc/server';
import { and, desc, eq } from 'drizzle-orm';
import { z } from 'zod';
import { CATALOG_EVENTS, core } from '#/core.ts';
import { withOrg } from '#/db/client.ts';
import { erkhetSyncLogs } from '#/db/schema/erkhet.ts';
import { lookupProducts } from '#/modules/deals/catalog.ts';
import { enabledSettings, type ErkhetSettings } from './config.ts';
import { ACTIONS } from './documents.ts';
import { queueSync, sendQuietly } from './sync.ts';

// Core's products, customers and companies, copied to Erkhet as they change.
// Erkhet keys them by code: a record without one is not sent, and a changed
// code reaches Erkhet as `oldCode`, the one it got last.

type Kind = 'product' | 'customer' | 'company';

type Change = 'create' | 'update' | 'delete';

const KINDS: Record<(typeof CATALOG_EVENTS)[number], Kind> = {
  'core.product.': 'product',
  'core.customer.': 'customer',
  'core.company.': 'company',
};

/** Core's verbs as Erkhet's: archived products and deleted contacts leave Erkhet too. */
const CHANGES: Record<string, Change> = {
  created: 'create',
  restored: 'create',
  updated: 'update',
  archived: 'delete',
  deleted: 'delete',
};

const Sent = z.object({ orderInfos: z.object({ object: z.object({ code: z.string() }) }) });

/** The code Erkhet last got for the record; null if it never got one. */
const lastCode = (orgId: string, kind: Kind, id: string) =>
  withOrg(orgId, async (tx) => {
    const [log] = await tx
      .select({ request: erkhetSyncLogs.request })
      .from(erkhetSyncLogs)
      .where(
        and(
          eq(erkhetSyncLogs.contentType, kind),
          eq(erkhetSyncLogs.contentId, id),
          eq(erkhetSyncLogs.status, 'success'),
        ),
      )
      .orderBy(desc(erkhetSyncLogs.createdAt))
      .limit(1);

    return Sent.safeParse(log?.request).data?.orderInfos.object.code ?? null;
  });

const gone = (error: unknown) => {
  if (error instanceof ORPCError && error.status === 404) return null;

  throw error;
};

/** The record as Erkhet takes it; null when it has no code. */
const objectOf = async (orgId: string, kind: Kind, id: string, settings: ErkhetSettings) => {
  const client = core.forOrg(orgId);

  if (kind === 'product') {
    const product = (await lookupProducts(orgId, [id])).get(id);

    return product?.code
      ? {
          code: product.code,
          name: product.name,
          nickname: '',
          measureUnit: product.unit,
          barcodes: product.barcode ?? '',
          unitPrice: product.price / 100,
          costAccount: settings.costAccount,
          saleAccount: settings.saleAccount,
          categoryCode: '',
          defaultCategory: settings.productCategoryCode,
          ...(product.weightGrams !== null && { weight: product.weightGrams / 1000 }),
        }
      : null;
  }

  if (kind === 'customer') {
    const customer = await client.customers.get({ id }).catch(gone);
    const name = [customer?.firstName, customer?.lastName].filter(Boolean).join(' ');

    return customer?.code
      ? {
          code: customer.code,
          name: name || customer.primaryEmail || settings.customerDefaultName,
          defaultCategory: settings.customerCategoryCode,
          email: customer.primaryEmail ?? '',
          phone: customer.primaryPhone ?? '',
        }
      : null;
  }

  const company = await client.companies.get({ id }).catch(gone);

  return company?.code
    ? {
        code: company.code,
        name: company.primaryName,
        defaultCategory: settings.companyCategoryCode,
        email: company.primaryEmail ?? '',
        phone: company.primaryPhone ?? '',
      }
    : null;
};

/** What core's event asks Erkhet to do with which record; null for other events. */
const changeOf = (event: DeliveredEvent) => {
  const prefix = CATALOG_EVENTS.find((candidate) => event.type.startsWith(candidate));
  const change = prefix ? CHANGES[event.type.slice(prefix.length)] : undefined;
  const id = event.data.entityId ?? event.data.subjectId;

  return prefix && change && id ? { kind: KINDS[prefix], change, id } : null;
};

/** Sends core's change of a product, customer or company to Erkhet, when it is on. */
export const sendCatalogChange = async (event: DeliveredEvent) => {
  const found = changeOf(event);
  const orgId = event.organizationId;

  if (!found) return;

  const settings = await withOrg(orgId, enabledSettings);

  if (!settings) return;

  const { kind, change, id } = found;
  const previous = await lastCode(orgId, kind, id);

  // A deleted record is gone from core: Erkhet removes the code it had.
  const object =
    change === 'delete'
      ? previous && { code: previous }
      : await objectOf(orgId, kind, id, settings);

  if (!object) return;

  const logId = await withOrg(orgId, (tx) =>
    queueSync(tx, {
      key: `${event.type}:${event.id}`,
      contentType: kind,
      contentId: id,
      action: kind === 'product' ? ACTIONS.product : ACTIONS.customer,
      request: { orderInfos: { action: change, oldCode: previous ?? object.code, object } },
    }),
  );

  if (logId) await sendQuietly(orgId, logId);
};
