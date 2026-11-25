import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import { ECOMMERCE } from '#/ecommerce-manifest.ts';
import { installPlugin } from './fake-plugins.ts';
import { close, listen } from './serve.ts';

const ForBranch = z.object({
  json: z.object({ branchId: z.string(), productIds: z.array(z.string()).min(1).max(1000) }),
});

const ChannelMove = z.object({
  json: z.object({
    branchId: z.string(),
    kind: z.enum(['sold', 'returned']),
    referenceId: z.string().max(100),
    referenceLabel: z.string().max(200),
    lines: z
      .array(z.object({ productId: z.string(), quantity: z.number().int().positive() }))
      .min(1)
      .max(500),
  }),
});

/** A channel move eCommerce got, with the organisation its call token was for. */
export type Move = z.infer<typeof ChannelMove>['json'] & { orgId: string; applied: boolean };

interface Store {
  id: string;
  name: string;
  /** What it sells, and how many it holds of each. */
  stock: Map<string, number>;
}

const textOf = async (request: IncomingMessage) => {
  let text = '';

  for await (const chunk of request) text += String(chunk);

  return text;
};

/**
 * eCommerce's stock procedures in process, as oRPC serves them at `/rpc/stock/*`: a store per
 * organisation and branch (`addStore`), `moves` it got, each applied once per store, reference
 * and kind. `control.down` answers 503; `control.refuse` answers that status.
 */
export const startEcommerce = async () => {
  const stores = new Map<string, Store>();
  const moves: Move[] = [];
  const control = { down: false, refuse: null as number | null };

  const storeAt = (orgId: string, branchId: string) => stores.get(`${orgId}/${branchId}`);

  const forBranch = (orgId: string, body: unknown) => {
    const { branchId, productIds } = ForBranch.parse(body).json;
    const store = storeAt(orgId, branchId);

    return {
      storeId: store?.id ?? null,
      storeName: store?.name ?? null,
      stock: store
        ? productIds.flatMap((productId) => {
            const held = store.stock.get(productId);

            return held === undefined ? [] : [{ productId, stock: held }];
          })
        : [],
    };
  };

  const channelMove = (orgId: string, body: unknown) => {
    const input = ChannelMove.parse(body).json;
    const store = storeAt(orgId, input.branchId);

    if (!store) return { storeId: null, applied: false, lines: [] };

    const done = moves.some(
      (move) =>
        move.applied &&
        move.orgId === orgId &&
        move.branchId === input.branchId &&
        move.referenceId === input.referenceId &&
        move.kind === input.kind,
    );

    moves.push({ ...input, orgId, applied: !done });

    if (done) return { storeId: store.id, applied: false, lines: [] };

    const lines = input.lines.flatMap(({ productId, quantity }) => {
      const held = store.stock.get(productId);

      if (held === undefined) return [];

      const change = input.kind === 'sold' ? -Math.min(quantity, held) : quantity;

      store.stock.set(productId, held + change);

      return [{ productId, change, balance: held + change, short: quantity - Math.abs(change) }];
    });

    return { storeId: store.id, applied: true, lines };
  };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };

    if (control.down) return reply(503, { json: { message: 'unavailable' } });

    if (control.refuse) return reply(control.refuse, { json: { message: 'refused' } });

    const orgId = (request.headers.authorization ?? '').replace(/^Bearer /, '');
    const body: unknown = JSON.parse(await textOf(request));

    if (request.url === '/rpc/stock/forBranch') return reply(200, { json: forBranch(orgId, body) });

    if (request.url === '/rpc/stock/channelMove') {
      return reply(200, { json: channelMove(orgId, body) });
    }

    return reply(404, { json: { message: 'not found' } });
  };

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      response.writeHead(400);
      response.end(error instanceof Error ? error.message : 'failed');
    });
  });

  const url = await listen(server, '127.0.0.1');

  return {
    moves,
    control,
    /** eCommerce installed in the organisation, with a store at the branch holding `stock`. */
    addStore: (orgId: string, branchId: string, name: string, stock: Record<string, number>) => {
      const store = { id: `store-${branchId}`, name, stock: new Map(Object.entries(stock)) };

      stores.set(`${orgId}/${branchId}`, store);
      installPlugin(orgId, ECOMMERCE, url);

      return store;
    },
    /** eCommerce installed in the organisation, with no store at any branch. */
    install: (orgId: string) => installPlugin(orgId, ECOMMERCE, url),
    close: () => close(server),
  };
};
