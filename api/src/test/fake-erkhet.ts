import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';

/** A document Erkhet got: its action and payload, with the JSON fields parsed. */
export interface Received {
  action: string;
  payload: Record<string, unknown>;
}

const Form = z.object({ action: z.string(), payload: z.string() });

const parseJsonFields = (payload: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(payload).map(([key, value]) => {
      if (typeof value !== 'string' || !/^[[{]/.test(value)) return [key, value];

      const parsed: unknown = JSON.parse(value);

      return [key, parsed];
    }),
  );

const textOf = async (request: IncomingMessage) => {
  let text = '';

  for await (const chunk of request) text += String(chunk);

  return text;
};

/**
 * Erkhet in process: it takes documents at `/api/message/` and answers
 * `/get-api/` from `stock`. `refuse` answers documents with an error message;
 * `down` answers 503, as when Erkhet is unreachable; `delayMs` answers documents that much later.
 */
export const startErkhet = async () => {
  const received: Received[] = [];
  const control = { refuse: null as string | null, down: false, delayMs: 0 };
  /** Stock by account, location and product code. */
  const stock: Record<string, Record<string, Record<string, number>>> = {};

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://erkhet');

    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };

    if (control.down) return reply(503, { message: 'unavailable' });

    if (url.pathname === '/api/message/' && request.method === 'POST') {
      const form = Form.parse(Object.fromEntries(new URLSearchParams(await textOf(request))));

      const payload = parseJsonFields(
        z.record(z.string(), z.unknown()).parse(JSON.parse(form.payload)),
      );

      if (form.action === 'check-order-synced') {
        const ids = z.array(z.string()).parse(payload.orderIds);

        const sent = new Set(
          received.flatMap((document) =>
            (
              z
                .array(z.object({ orderId: z.string() }).loose())
                .safeParse(document.payload.orderInfos).data ?? []
            ).map((info) => info.orderId),
          ),
        );

        const data = Object.fromEntries(
          ids
            .filter((id) => sent.has(id))
            .map((id) => [
              id,
              { isSynced: true, date: '2026-11-16', bill_number: `B-${id.slice(0, 4)}` },
            ]),
        );

        return reply(200, { status: 'success', data: JSON.stringify(data) });
      }

      if (control.delayMs) await new Promise((resolve) => setTimeout(resolve, control.delayMs));

      if (control.refuse) return reply(200, { message: control.refuse });

      received.push({ action: form.action, payload });

      return reply(200, { status: 'success' });
    }

    if (url.pathname === '/get-api/' && url.searchParams.get('kind') === 'remainder') {
      const codes = (url.searchParams.get('inventories') ?? '').split(',');
      const answer: typeof stock = {};

      for (const account of (url.searchParams.get('accounts') ?? '').split(',')) {
        for (const location of (url.searchParams.get('locations') ?? '').split(',')) {
          const here = stock[account]?.[location] ?? {};

          answer[account] = {
            ...answer[account],
            [location]: Object.fromEntries(
              codes.flatMap((code) => {
                const count = here[code];

                return count === undefined ? [] : [[code, count] as const];
              }),
            ),
          };
        }
      }

      return reply(200, answer);
    }

    return reply(404, { message: 'not found' });
  };

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      response.writeHead(500);
      response.end(error instanceof Error ? error.message : 'failed');
    });
  });

  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));

  const address: AddressInfo | string | null = server.address();
  const port = typeof address === 'object' && address ? address.port : 0;

  return {
    received,
    control,
    stock,
    url: `http://127.0.0.1:${port}`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};
