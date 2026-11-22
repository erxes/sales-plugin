import { ORPCError } from '@orpc/server';
import { ClientConfig } from '@sales/api/pos-client';
import { z } from 'zod';
import { config } from '#/config.ts';

const Refusal = z.object({ message: z.string() });

/** Calls the sales API's `/pos-client` signed with the POS token, and parses its answer. */
export const callSales = async <T extends z.ZodType>(
  token: string,
  path: string,
  schema: T,
  body?: unknown,
): Promise<z.infer<T>> => {
  const url = `${config.salesUrl}/pos-client${path}`;

  const response = await fetch(url, {
    method: body === undefined ? 'GET' : 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      ...(body === undefined ? {} : { 'content-type': 'application/json' }),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(30_000),
  }).catch((error: unknown) => {
    throw new ORPCError('SERVICE_UNAVAILABLE', {
      message: `Could not reach ${url}: check the internet`,
      cause: error,
    });
  });

  const answer: unknown = await response.json().catch(() => null);

  if (!response.ok) {
    throw new ORPCError(response.status === 401 ? 'UNAUTHORIZED' : 'BAD_GATEWAY', {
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
