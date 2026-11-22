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
 * Calls the sales API's `/pos-client` signed with the POS token, and parses its answer. Past
 * `timeout` ms the API counts as out of reach.
 */
export const callSales = async <T extends z.ZodType>(
  token: string,
  path: string,
  schema: T,
  body?: unknown,
  timeout = 30_000,
): Promise<z.infer<T>> => {
  const url = `${config.salesUrl}/pos-client${path}`;

  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(timeout),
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

/** Pulls the POS's config from the sales API. */
export const pullConfig = (token: string) => callSales(token, '/config', ClientConfig);
