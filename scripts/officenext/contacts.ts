import type { DealRelation } from '../../api/src/db/schema/deals.ts';
import { Text } from '../../api/src/legacy/officenext/common.ts';
import { CARD_TYPES } from '../../api/src/legacy/officenext/pipelines.ts';
import { documents, existing, idOf, type Run } from './run.ts';

/**
 * Deal links from old `conformities` (pairs of records): a deal's customer, company and related
 * deals. A deal holds one customer and one company now, so a deal's first link of each wins and
 * the rest are reported. Links to other plugins' records (tasks, tickets) are theirs.
 */

const SOURCES = ['erxes.conformities', 'erxes_office.conformities'];

const OTHER: Record<string, 'customer' | 'company' | 'deal'> = {
  customer: 'customer',
  customerIds: 'customer',
  company: 'company',
  companyIds: 'company',
  ...Object.fromEntries(CARD_TYPES.map((type) => [type, 'deal'])),
};

const OWNERS: Record<string, string> = {
  task: 'a task: Operation’s link',
  ticket: 'a ticket: Frontline’s link',
  form_submission: 'a form submission: core’s link',
};

interface Pair {
  source: string;
  id: string;
  dealId: string;
  kind: 'customer' | 'company' | 'deal';
  otherId: string;
  /** Why it was left out; null once a deal takes it. */
  reason: string | null;
}

export interface Contacts {
  contacts: (
    dealId: string,
    doc: { customerId: string | null; companyId: string | null },
  ) => { customerId: string | null; companyId: string | null; relations: DealRelation[] };
  /** Reports each pair once the deals are in: copied with a deal this run inserted, or why not. */
  settle: (inserted: Set<string>, dealIds: Set<string>) => void;
}

const sideOf = (main: string | null, rel: string | null) =>
  main && CARD_TYPES.some((type) => type === main)
    ? 'main'
    : rel && CARD_TYPES.some((type) => type === rel)
      ? 'rel'
      : null;

const readPairs = async (run: Run) => {
  const pairs: Pair[] = [];
  const cards = [...CARD_TYPES];

  for (const source of SOURCES) {
    for await (const document of documents(run, source, {
      $or: [{ mainType: { $in: cards } }, { relType: { $in: cards } }],
    })) {
      run.report.seen(source);

      const [mainType, mainId, relType, relId] = [
        'mainType',
        'mainTypeId',
        'relType',
        'relTypeId',
      ].map((key) => Text.parse(document[key]));

      const side = sideOf(mainType ?? null, relType ?? null);

      const [dealId, otherType, otherId] =
        side === 'main' ? [mainId, relType, relId] : [relId, mainType, mainId];

      const kind = otherType ? OTHER[otherType] : undefined;

      if (!dealId || !otherId || !otherType)
        run.report.skip(source, idOf(document), 'incomplete pair');
      else if (!kind)
        run.report.skip(
          source,
          idOf(document),
          `links ${OWNERS[otherType] ?? `${otherType}: no place in sales`}`,
        );
      else
        pairs.push({
          source,
          id: idOf(document),
          dealId,
          kind,
          otherId,
          reason: 'deal not imported',
        });
    }
  }

  return pairs;
};

/** Customers and companies that still exist in the old databases (main or the v1 copy). */
const stillThere = async (run: Run, collection: 'customers' | 'companies', ids: string[]) => {
  const unique = [...new Set(ids)];
  const main = await existing(run, `erxes.${collection}`, unique);

  const office = await existing(
    run,
    `erxes_office.${collection}`,
    unique.filter((id) => !main.has(id)),
  );

  return new Set([...main, ...office]);
};

export const loadContacts = async (run: Run): Promise<Contacts> => {
  const pairs = await readPairs(run);

  const customers = await stillThere(
    run,
    'customers',
    pairs.flatMap((pair) => (pair.kind === 'customer' ? [pair.otherId] : [])),
  );

  const companies = await stillThere(
    run,
    'companies',
    pairs.flatMap((pair) => (pair.kind === 'company' ? [pair.otherId] : [])),
  );

  const byDeal = new Map<string, Pair[]>();

  for (const pair of pairs) {
    const gone =
      (pair.kind === 'customer' && !customers.has(pair.otherId)) ||
      (pair.kind === 'company' && !companies.has(pair.otherId));

    if (gone) {
      run.report.skip(pair.source, pair.id, `${pair.kind} no longer exists`);
      continue;
    }

    byDeal.set(pair.dealId, [...(byDeal.get(pair.dealId) ?? []), pair]);
  }

  const { mapId } = run.context;

  const contacts: Contacts['contacts'] = (dealId, doc) => {
    let customerId = doc.customerId ? mapId('customer', doc.customerId) : null;
    let companyId = doc.companyId ? mapId('company', doc.companyId) : null;
    const relations: DealRelation[] = [];

    for (const pair of byDeal.get(dealId) ?? []) {
      if (pair.kind === 'deal') {
        relations.push({ dealId: pair.otherId });
        pair.reason = null;
      } else if (pair.kind === 'customer') {
        const id = mapId('customer', pair.otherId);

        customerId ??= id;
        pair.reason = customerId === id ? null : 'the deal holds one customer; it has another';
      } else {
        const id = mapId('company', pair.otherId);

        companyId ??= id;
        pair.reason = companyId === id ? null : 'the deal holds one company; it has another';
      }
    }

    return { customerId, companyId, relations };
  };

  const settle: Contacts['settle'] = (inserted, dealIds) => {
    for (const pair of [...byDeal.values()].flat()) {
      if (!dealIds.has(pair.dealId)) run.report.skip(pair.source, pair.id, 'deal not imported');
      else if (!inserted.has(pair.dealId))
        run.report.skip(pair.source, pair.id, 'deal already imported');
      else if (pair.reason) run.report.skip(pair.source, pair.id, pair.reason);
      else run.report.copied(pair.source);
    }
  };

  return { contacts, settle };
};
