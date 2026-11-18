import { randomBytes } from 'node:crypto';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { z } from 'zod';
import { close, listen } from './serve.ts';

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

/** The one company the fake tax office knows. */
export const TAXPAYER = { regNo: '1234567', tin: '10000000001', name: 'Acme LLC' };

/**
 * The merchant's PosAPI and the tax office's lookup, in process. `refuse` makes the next
 * receipts fail until set back to false; `down` drops every connection unanswered, as an
 * unreachable PosAPI; `delayMs` answers receipts that much later. `host` names this machine as
 * the plugin reaches it: any but loopback listens on every interface, for a plugin in a
 * container. Bill ids are unique across runs, as a shared database keeps them.
 */
export const startPosApi = async (host = '127.0.0.1') => {
  const state = {
    puts: [] as z.infer<typeof Put>[],
    returns: [] as z.infer<typeof Bill>[],
    bills: [] as string[],
  };

  const prefix = randomBytes(3).toString('hex');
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
      state.bills.push(`bill-${prefix}-${state.puts.length}`);

      return reply(200, {
        status: 'SUCCESS',
        id: state.bills.at(-1),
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
      const known = url.searchParams.get('regNo') === TAXPAYER.regNo;

      return reply(200, known ? { status: 200, data: TAXPAYER.tin } : { status: 400, data: null });
    }

    if (url.pathname === '/check/getInfo')
      return reply(200, { status: 200, data: { name: TAXPAYER.name } });

    return reply(404, { message: 'not found' });
  };

  const server = createServer((request, response) => {
    handle(request, response).catch((error: unknown) => {
      response.writeHead(500);
      response.end(error instanceof Error ? error.message : 'failed');
    });
  });

  const url = await listen(server, host);

  return { ...state, control, url, checkTaxpayerUrl: `${url}/check`, close: () => close(server) };
};
