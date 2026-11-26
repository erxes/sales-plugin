import { z } from 'zod';

// Papa Logistic's organisation API: every endpoint is a JSON POST answering
// `{ success, message, data }`. Call it outside a transaction: it can take seconds.

const TIMEOUT_MS = 15_000;

// Papa's docs send this app-version header on many organisation endpoints; every request carries it.
const VERSION_HEADER = 'ios/1.1.1';

export class PapaError extends Error {
  readonly status: number;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'PapaError';
    this.status = status;
  }
}

/** No answer (timeout, network) or a server error: Papa may have done it anyway. */
export const isUncertain = (error: unknown) =>
  error instanceof PapaError && (error.status === 0 || error.status >= 500);

const Envelope = z.looseObject({
  success: z.boolean().optional(),
  message: z.string().nullish(),
  data: z.unknown(),
});

const Token = z.looseObject({ access_token: z.string().min(1), staff_id: z.string().nullish() });

/** Where a connection keeps Papa's token between calls. */
interface TokenStore {
  get: () => Promise<string | null>;
  set: (token: string) => Promise<void>;
}

interface PapaAccount {
  url: string;
  clientId: string;
  clientSecret: string;
}

/** What Papa is sent: a JSON body, built by the endpoint that calls it (`api.ts`). */
type PapaBody = Readonly<Record<string, unknown>>;

const jsonOf = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
};

const post = async (url: string, body: PapaBody, token?: string) => {
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json',
        updateversion: VERSION_HEADER,
        ...(token && { authorization: `Bearer ${token}` }),
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });

    return { status: response.status, text: await response.text() };
  } catch (error) {
    throw new PapaError(
      `Papa could not be reached: ${error instanceof Error ? error.message : String(error)}`,
      0,
    );
  }
};

/** Papa's `data`, parsed; a refusal, an error status or no answer throws `PapaError`. */
export const send = async <T extends z.ZodType>(
  url: string,
  path: string,
  body: PapaBody,
  schema: T,
  token?: string,
): Promise<z.output<T>> => {
  const { status, text } = await post(`${url}${path}`, body, token);
  const envelope = Envelope.safeParse(jsonOf(text)).data;

  if (status >= 400 || !envelope || envelope.success === false) {
    const message = envelope?.message || text.slice(0, 300) || `HTTP ${String(status)}`;

    throw new PapaError(`Papa ${path}: ${message}`, status);
  }

  const data = schema.safeParse(envelope.data);

  if (!data.success) {
    throw new PapaError(`Papa ${path} answered in a shape erxes does not know`, 502);
  }

  return data.data;
};

/** One Papa account, signed in on first use; `token` keeps the access token between calls. */
export const connect = (account: PapaAccount, token: TokenStore) => {
  const authenticate = async () => {
    const answer = await send(
      account.url,
      '/auth/token',
      { client_id: account.clientId, client_secret: account.clientSecret },
      Token,
    );

    await token.set(answer.access_token);

    return answer;
  };

  /** Signed in; signs in again once when Papa turns the kept token down. */
  const call = async <T extends z.ZodType>(path: string, body: PapaBody, schema: T) => {
    const kept = (await token.get()) ?? (await authenticate()).access_token;

    try {
      return await send(account.url, path, body, schema, kept);
    } catch (error) {
      if (!(error instanceof PapaError) || (error.status !== 401 && error.status !== 403)) {
        throw error;
      }

      return send(account.url, path, body, schema, (await authenticate()).access_token);
    }
  };

  return { url: account.url, authenticate, call };
};

export type Papa = ReturnType<typeof connect>;
