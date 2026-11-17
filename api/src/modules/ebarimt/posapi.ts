import { ORPCError } from '@orpc/server';
import { z } from 'zod';

// The merchant's PosAPI and the tax office's taxpayer lookup. Every call has a
// timeout and parses the answer; call them outside a transaction.

const TIMEOUT_MS = 10_000;

const PutAnswer = z.object({
  status: z.string().optional(),
  id: z.string().nullish(),
  date: z.string().nullish(),
  lottery: z.string().nullish(),
  qrData: z.string().nullish(),
  message: z.string().nullish(),
});

const ErrorAnswer = z.object({ message: z.string().nullish() });

const TaxpayerAnswer = z.object({
  status: z.number().optional(),
  data: z.union([z.string(), z.object({ name: z.string().nullish() })]).nullish(),
});

const describe = (error: unknown) =>
  error instanceof Error ? error.message : 'Could not reach PosAPI';

const send = (url: string, method: 'POST' | 'DELETE', body: unknown) =>
  fetch(`${url.replace(/\/+$/, '')}/rest/receipt`, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });

export type PutResult =
  | {
      ok: true;
      billId: string | null;
      billDate: string | null;
      lottery: string | null;
      qrData: string | null;
      response: unknown;
    }
  | { ok: false; error: string; response: unknown };

/** Sends a receipt; a refusal or an unreachable PosAPI comes back as `ok: false`. */
export const putReceipt = async (url: string, receipt: unknown): Promise<PutResult> => {
  try {
    const response: unknown = await (await send(url, 'POST', receipt)).json();
    const answer = PutAnswer.parse(response);

    if (answer.status !== 'SUCCESS') {
      return { ok: false, error: answer.message ?? 'PosAPI refused the receipt', response };
    }

    return {
      ok: true,
      billId: answer.id ?? null,
      billDate: answer.date ?? null,
      lottery: answer.lottery ?? null,
      qrData: answer.qrData ?? null,
      response,
    };
  } catch (error) {
    return { ok: false, error: describe(error), response: null };
  }
};

/** Why a return failed, and whether PosAPI answered at all. */
export interface ReturnFailure {
  error: string;
  reached: boolean;
}

/** Returns (cancels) an issued receipt; null when PosAPI took it. */
export const deleteReceipt = async (
  url: string,
  bill: { id: string; date: string },
): Promise<ReturnFailure | null> => {
  try {
    const response = await send(url, 'DELETE', bill);

    if (response.status === 200) return null;

    const body: unknown = await response.json().catch(() => null);

    return {
      error: ErrorAnswer.safeParse(body).data?.message ?? 'PosAPI refused the return',
      reached: true,
    };
  } catch (error) {
    return { error: describe(error), reached: false };
  }
};

const TIN = /^(\d{11}|\d{12}|\d{14})$/;
const REG_NO = /^([А-ЯЁӨҮ]{2}\d{8}|\d{7})$/iu;

/** A registration or tax number the tax office may know. */
export const looksLikeCompanyNo = (no: string) => TIN.test(no) || REG_NO.test(no);

/**
 * A company's tax number (TIN) and name from its registration or tax number.
 * Fails with BAD_REQUEST for an unknown number, SERVICE_UNAVAILABLE when the
 * tax office does not answer.
 */
export const findCompany = async (checkTaxpayerUrl: string, no: string) => {
  const read = (path: string) =>
    fetch(`${checkTaxpayerUrl.replace(/\/+$/, '')}/${path}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })
      .then(async (response) => TaxpayerAnswer.parse(await response.json()))
      .catch((error: unknown) => {
        throw new ORPCError('SERVICE_UNAVAILABLE', {
          message: 'The tax office could not be reached. Try again shortly.',
          cause: error,
        });
      });

  let tin = no.trim();

  if (!TIN.test(tin)) {
    if (!REG_NO.test(tin)) {
      throw new ORPCError('BAD_REQUEST', { message: 'Enter a valid registration or tax number' });
    }

    const found = await read(`getTinInfo?regNo=${encodeURIComponent(tin)}`);

    if (found.status !== 200 || typeof found.data !== 'string') {
      throw new ORPCError('BAD_REQUEST', { message: `No company with registration number ${no}` });
    }

    tin = found.data;
  }

  const info = await read(`getInfo?tin=${encodeURIComponent(tin)}`);
  const name = typeof info.data === 'object' ? (info.data?.name ?? null) : null;

  return { tin, name };
};
