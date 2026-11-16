import { ORPCError } from '@orpc/server';
import { z } from 'zod';

// Erkhet's two doors: `POST <url>/api/message/` takes documents (a form whose
// `payload` is JSON), `GET <url>/get-api/` answers questions such as stock.
// Every call has a timeout and parses the answer; call them outside a transaction.

const TIMEOUT_MS = 30_000;

/** What Erkhet needs to know who is calling. */
export interface Credentials {
  url: string;
  apiKey: string;
  apiSecret: string;
  apiToken: string;
}

const Answer = z.looseObject({
  message: z.unknown().optional(),
  error: z.unknown().optional(),
  status: z.unknown().optional(),
  data: z.unknown().optional(),
});

const base = (url: string) => url.replace(/\/+$/, '').replace(/\/api\/message$/, '');

const textOf = (value: unknown) => {
  if (value === undefined || value === null || value === '') return null;

  return typeof value === 'string' ? value : JSON.stringify(value);
};

/** Erkhet's answer: JSON when it is, else the text (a Django error page). */
const read = async (response: Response): Promise<unknown> => {
  const text = await response.text();

  if (!text) return {};

  try {
    const parsed: unknown = JSON.parse(text);

    return parsed;
  } catch {
    return text;
  }
};

/** Why Erkhet refused, or null when it took the document. */
const refusal = (response: Response, body: unknown) => {
  if (typeof body === 'string') {
    const title = /<title>([\s\S]*?)<\/title>/i.exec(body)?.[1]?.trim();

    return title || body.slice(0, 500) || `Erkhet answered ${response.status}`;
  }

  const answer = Answer.safeParse(body).data;
  const nested = Answer.safeParse(answer?.data).data;

  const reason =
    textOf(answer?.error) ??
    textOf(nested?.error) ??
    textOf(answer?.message) ??
    textOf(nested?.message) ??
    (answer?.status === 'error' ? 'Erkhet refused the document' : null);

  if (reason) return reason;

  return response.ok ? null : `Erkhet answered ${response.status} ${response.statusText}`;
};

export type SendResult =
  | { ok: true; response: unknown }
  /** `reached`: Erkhet answered and refused; else it could not be reached. */
  | { ok: false; reached: boolean; error: string; response: unknown };

/** The form Erkhet takes: `payload` is the document as JSON. */
export const messageBody = (action: string, payload: Record<string, unknown>) => ({
  action,
  isEbarimt: 'false',
  payload: JSON.stringify(payload),
  isJson: 'true',
  thirdService: 'true',
});

/** Sends a document; a refusal or an unreachable Erkhet comes back as `ok: false`. */
export const sendMessage = async (
  url: string,
  body: Record<string, string>,
): Promise<SendResult> => {
  let response: Response;

  try {
    response = await fetch(`${base(url)}/api/message/`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (error) {
    return {
      ok: false,
      reached: false,
      error: error instanceof Error ? error.message : 'Could not reach Erkhet',
      response: null,
    };
  }

  const answer = await read(response);
  const reason = refusal(response, answer);

  // A 5xx is Erkhet down, not Erkhet saying no: it is worth sending again.
  if (reason) return { ok: false, reached: response.status < 500, error: reason, response: answer };

  return { ok: true, response: answer };
};

/** Asks Erkhet's `get-api`; SERVICE_UNAVAILABLE when it does not answer. */
export const getApi = async (url: string, params: Record<string, string>) => {
  const address = new URL(`${base(url)}/get-api/`);

  for (const [key, value] of Object.entries(params)) address.searchParams.set(key, value);

  try {
    const response = await fetch(address, { signal: AbortSignal.timeout(TIMEOUT_MS) });
    const answer = await read(response);
    const reason = refusal(response, answer);

    if (reason) throw new Error(reason);

    return answer;
  } catch (error) {
    throw new ORPCError('SERVICE_UNAVAILABLE', {
      message: `Erkhet did not answer: ${error instanceof Error ? error.message : 'unknown error'}`,
      cause: error,
    });
  }
};

/** The credentials Erkhet takes in a document's payload. */
export const authOf = (credentials: Credentials) => ({
  token: credentials.apiToken,
  apiKey: credentials.apiKey,
  apiSecret: credentials.apiSecret,
});
