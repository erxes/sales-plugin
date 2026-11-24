import {
  type AnyProcedure,
  call,
  isProcedure,
  ORPCError,
  resolveContractProcedures,
} from '@orpc/server';
import { beforeAll, describe, expect, it } from 'vite-plus/test';
import { saveOrders } from '#/modules/pos/client/sync.ts';
import { router } from '#/router.ts';
import { clientAs, memberOf, pipelineWith, unitIn } from '#/test/client.ts';
import { addCategory, addCompany, addCustomer, addProduct, addUser } from '#/test/fake-core.ts';
import { inputsFor, type Seeded } from '#/test/inputs.ts';

// Every procedure, found by walking the router, so a new one is covered the day it lands.
// Removals run last, so the others still find the records.
const DESTRUCTIVE = /remove|archive/i;
const procedures: [string, AnyProcedure][] = [];

await resolveContractProcedures({ router, path: [] }, ({ contract, path }) => {
  if (isProcedure(contract)) procedures.push([path.join('.'), contract]);
});

const ordered = procedures.toSorted(
  ([a], [b]) => Number(DESTRUCTIVE.test(a)) - Number(DESTRUCTIVE.test(b)),
);

/** What `procedure` answered `input`, or how it crashed; a refusal with a 4xx is neither. */
const crash = async (orgId: string, procedure: AnyProcedure, input: unknown) => {
  try {
    return {
      answer: await call(procedure, input, { context: { member: memberOf(orgId) } }),
      crash: null,
    };
  } catch (error) {
    if (error instanceof ORPCError && error.status < 500) return { answer: null, crash: null };

    return {
      answer: null,
      crash: `${JSON.stringify(input)}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
};

/** An organisation with one record of each kind, and their ids. */
const seed = async (orgId: string): Promise<Seeded> => {
  const client = clientAs(orgId);
  const category = await addCategory(orgId, 'Drinks');
  const product = await addProduct(orgId, { name: 'Tea', code: 'T-1', categoryId: category.id });
  const otherProduct = await addProduct(orgId, { name: 'Cup', code: 'C-1' });
  const customer = addCustomer(orgId, { firstName: 'Ann' });
  const company = addCompany(orgId, 'Nomad LLC', '1234567');
  const branch = await unitIn(orgId, { kind: 'branch', name: 'Central' });
  const department = await unitIn(orgId, { kind: 'department', name: 'Sales' });
  const user = `user-${orgId}`;

  addUser(orgId, user, 'ann@example.com');

  const { board, pipeline, stages } = await pipelineWith(client, ['New', 'Won']);
  const stage = stages[0]?.id ?? '';

  const label = await client.labels.create({
    pipelineId: pipeline.id,
    name: 'Hot',
    color: '#ef4444',
  });

  const deal = await client.deals.create({
    stageId: stage,
    name: 'Tea for the office',
    customerId: customer.id,
    lines: [{ productId: product.id, quantity: 2 }],
  });

  const [line] = (await client.deals.get({ id: deal.id })).lines;
  const checklist = await client.checklists.create({ dealId: deal.id, title: 'Delivery' });

  const [item] = await client.checklists.addItems({
    checklistId: checklist.id,
    content: 'Pack it',
  });

  const pos = await client.pos.create({ name: 'Cafe', paymentTypes: [] });

  const [order] = await saveOrders({ orgId, posId: pos.id }, [
    {
      id: `order-${orgId}`,
      number: '1',
      status: 'complete',
      type: 'eat',
      isPre: false,
      createdAt: new Date('2026-11-10T02:00:00Z'),
      paidAt: new Date('2026-11-10T02:05:00Z'),
      cashAmount: 600,
      mobileAmount: 0,
      paidAmounts: [],
      lines: [
        {
          productId: product.id,
          name: 'Tea',
          quantity: 2,
          unitPrice: 300,
          discountPercent: 0,
          discount: 0,
          isPackage: false,
          isTake: false,
        },
      ],
      receipts: [],
    },
  ]);

  const rule = await client.ebarimtRules.create({
    title: 'Books',
    kind: 'vat',
    taxType: 'VAT_FREE',
    taxCode: '305',
    productIds: [product.id],
  });

  return {
    category: category.id,
    product: product.id,
    otherProduct: otherProduct.id,
    customer: customer.id,
    company: company.id,
    branch: branch.id,
    department: department.id,
    user,
    board: board.id,
    pipeline: pipeline.id,
    stage,
    label: label.id,
    deal: deal.id,
    line: line?.id ?? '',
    checklist: checklist.id,
    checklistItem: item?.id ?? '',
    pos: pos.id,
    order: (order && 'id' in order && order.id) || '',
    rule: rule.id,
  };
};

const OWN = 'org-inputs';
const OTHER = 'org-inputs-other';
let ids: Seeded = {};

beforeAll(async () => {
  ids = await seed(OWN);
  await seed(OTHER);
});

// The ids of sales records: an answer to another organisation never holds one it wasn't sent.
const SALES_KINDS = ['board', 'pipeline', 'stage', 'label', 'deal', 'line', 'checklist'];

describe('every procedure', () => {
  it.each(ordered)(
    '%s answers bad and foreign input with a 4xx, never a crash',
    async (path, procedure) => {
      const found = [];

      for (const input of inputsFor(procedure, ids, path)) {
        const result = await crash(OTHER, procedure, input);
        const answer = JSON.stringify(result.answer) ?? '';
        const asked = JSON.stringify(input) ?? '';

        const leaked = SALES_KINDS.filter(
          (kind) => ids[kind] && answer.includes(ids[kind]) && !asked.includes(ids[kind]),
        );

        if (result.crash) found.push(`as another organisation, ${result.crash}`);

        if (leaked.length) found.push(`another organisation got ${leaked.join(', ')}: ${answer}`);
      }

      for (const input of inputsFor(procedure, ids, path)) {
        const result = await crash(OWN, procedure, input);

        if (result.crash) found.push(result.crash);
      }

      expect(found).toEqual([]);
    },
  );
});
