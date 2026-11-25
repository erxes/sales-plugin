import { ORPCError } from '@orpc/server';
import { ClientConfig } from '@sales/api/pos-client';
import { z } from 'zod';
import { config } from '#/config.ts';

const Refusal = z.object({ message: z.string() });

/** The sales API's refusal for the till: its token, its request, or the API itself failing. */
const refusalCode = (status: number) => {
  if (status === 401) return 'UNAUTHORIZED';

  return status < 500 ? 'BAD_REQUEST' : 'BAD_GATEWAY';
};

/**
 * Calls the sales API's `/pos-client` signed with the POS token, and parses its answer. A call the
 * till waits on while selling gives up after `timeoutMs`, so an order is never held up for long
 * when the internet is down.
 */
export const callSales = async <T extends z.ZodType>(
  token: string,
  path: string,
  schema: T,
  body?: unknown,
  { timeoutMs = 30_000 }: { timeoutMs?: number } = {},
): Promise<z.infer<T>> => {
  const url = `${config.salesUrl}/pos-client${path}`;

  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  }).catch((error: unknown) => {
    throw new ORPCError('SERVICE_UNAVAILABLE', {
      message: `Could not reach ${url}: check the internet`,
      cause: error,
    });
  });

  const answer: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ORPCError(refusalCode(response.status), {
      message:
        Refusal.safeParse(answer).data?.message ?? `The sales API answered ${response.status}`,
    });
  }

  const parsed = schema.safeParse(answer);

  if (!parsed.success) {
    throw new ORPCError('BAD_GATEWAY', {
      message: `The sales API sent an answer this hub can't read: ${z.prettifyError(parsed.error)}`,
    });
  }

  return parsed.data;
};

/** A call the till can't make offline: out of reach, it says so in the cashier's words. */
export const needsInternet = <T>(call: Promise<T>, message: string) =>
  call.catch((error: unknown) => {
    if (error instanceof ORPCError && error.code === 'SERVICE_UNAVAILABLE') {
      throw new ORPCError('SERVICE_UNAVAILABLE', { message, cause: error });
    }

    throw error;
  });

/** Pulls the POS's config from the sales API. */
export const pullConfig = (token: string) => callSales(token, '/config', ClientConfig);
