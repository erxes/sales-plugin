import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import type { AddressInfo } from 'node:net';
import { z } from 'zod';

const Bill = z.object({ id: z.string(), date: z.string() });

/** What PosAPI got, parsed loosely: tests read the receipts' totals and lines. */
const Put = z.looseObject({
  totalAmount: z.number(),
  totalVAT: z.number(),
  totalCityTax: z.number(),
  type: z.string(),
  customerTin: z.string().optional(),
  inactiveId: z.string().optional(),
  receipts: z.array(
    z.looseObject({
      taxType: z.string(),
      totalVAT: z.number(),
      items: z.array(z.looseObject({ name: z.string(), qty: z.number(), totalAmount: z.number() })),
    }),
  ),
  payments: z.array(z.object({ code: z.string(), paidAmount: z.number() }).loose()),
});

const bodyOf = async (request: IncomingMessage) => {
  let text = '';

  for await (const chunk of request) text += String(chunk);

  const parsed: unknown = text ? JSON.parse(text) : null;

  return parsed;
};

/** Registration number → tax number the fake tax office knows. */
const TAXPAYERS = new Map([['1234567', '10000000001']]);

/**
 * The merchant's PosAPI and the tax office's lookup, in process. `refuse` makes the next
 * receipts fail until set back to false; `down` drops every connection unanswered, as an
 * unreachable PosAPI; `delayMs` answers receipts that much later.
 */
export const startPosApi = async () => {
  const state = { puts: [] as z.infer<typeof Put>[], returns: [] as z.infer<typeof Bill>[] };
  const control = { refuse: false, down: false, delayMs: 0 };

  const handle = async (request: IncomingMessage, response: ServerResponse) => {
    const url = new URL(request.url ?? '/', 'http://posapi');

    const reply = (status: number, body: unknown) => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(body));
    };

    if (control.down) {
      request.socket.destroy();

      return undefined;
    }

    if (url.pathname === '/rest/receipt' && control.delayMs) {
      await new Promise((resolve) => setTimeout(resolve, control.delayMs));
    }

    if (url.pathname === '/rest/receipt' && request.method === 'POST') {
      if (control.refuse)
        return reply(200, { status: 'ERROR', message: 'Merchant not registered' });

      state.puts.push(Put.parse(await bodyOf(request)));

      return reply(200, {
        status: 'SUCCESS',
        id: `bill-${state.puts.length}`,
        date: '2026-11-14 10:00:00',
        lottery: 'AB 12345678',
        qrData: `qr-${state.puts.length}`,
      });
    }

    if (url.pathname === '/rest/receipt' && request.method === 'DELETE') {
      state.returns.push(Bill.parse(await bodyOf(request)));

      return reply(200, {});
    }

    if (url.pathname === '/check/getTinInfo') {
      const tin = TAXPAYERS.get(url.searchParams.get('regNo') ?? '');

      return reply(200, tin ? { status: 200, data: tin } : { status: 400, data: null });
    }

    if (url.pathname === '/check/getInfo')
      return reply(200, { status: 200, data: { name: 'Acme LLC' } });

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
  const url = `http://127.0.0.1:${port}`;

  return {
    ...state,
    control,
    url,
    checkTaxpayerUrl: `${url}/check`,
    close: () => new Promise<void>((resolve) => server.close(() => resolve())),
  };
};
