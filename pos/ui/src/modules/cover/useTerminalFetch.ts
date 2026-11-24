import { useQueryClient } from '@tanstack/react-query';
import { useAtomValue } from 'jotai';
import { useRef, useState } from 'react';
import { z } from 'zod';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { orpc } from '@/lib/orpc';
import type { Bank, Cover } from '@/lib/types';
import { BANKS } from '@/modules/payment/labels';
import { golomtIdAtom, golomtPortNoAtom } from '@/store/ui.store';
import { settle } from './terminals';

/**
 * A settlement on its way: kept in the browser from before the terminal is called until the hub
 * has its answer, so a reload or a lost connection can't lose what the terminal said.
 */
const Pending = z.object({
  coverId: z.string(),
  resultId: z.string(),
  bank: z.enum(BANKS),
  response: z.string().optional(),
});

type Pending = z.infer<typeof Pending>;

const storageKey = (coverId: string) => `cover-terminal-result:${coverId}`;
const UNKNOWN = 'unknown; verify the terminal before retrying settlement';
const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

const readPending = (coverId: string) => {
  try {
    const kept = Pending.safeParse(JSON.parse(localStorage.getItem(storageKey(coverId)) ?? 'null'));

    return kept.success && kept.data.coverId === coverId ? kept.data : null;
  } catch {
    return null;
  }
};

/** Whether the hub holds the request's answer (the same one, when the browser kept one). */
const answeredOn = (cover: Cover, entry: Pending) =>
  cover.details.some((detail) =>
    detail.terminalResults.some(
      (result) =>
        result.id === entry.resultId &&
        result.response !== undefined &&
        (entry.response === undefined || result.response === entry.response),
    ),
  );

/** Runs one job at a time: a second click while a terminal settles asks for nothing. */
const useAlone = () => {
  const running = useRef(false);
  const [busy, setBusy] = useState(false);

  const alone = async (job: () => Promise<void>) => {
    if (running.current) return;

    running.current = true;
    setBusy(true);

    try {
      await job();
    } catch (error) {
      onError(messageOf(error));
    } finally {
      running.current = false;
      setBusy(false);
    }
  };

  return { alone, busy };
};

/**
 * Asks a bank's terminal to settle and keeps its answer on the cash-up, as the old client did:
 * the counts are saved and the request booked on the hub before the terminal is called, a failed
 * call is kept as an unknown outcome, and one request runs at a time. `pending` is a request
 * whose answer the hub doesn't have yet; `retryPending` finishes it without calling the terminal
 * again.
 */
export const useTerminalFetch = (cover: Cover, saveCounts: () => Promise<unknown>) => {
  const queryClient = useQueryClient();
  const { config } = useConfig();
  const device = { terminalId: useAtomValue(golomtIdAtom), portNo: useAtomValue(golomtPortNoAtom) };
  const { alone, busy } = useAlone();
  const [pending, setPending] = useState(() => readPending(cover.id));

  /** Keeps the request, or its answer, on the hub; the page shows what the hub then holds. */
  const persist = async (entry: Pending) => {
    const held = await orpc.covers.terminalResult.call({
      id: entry.coverId,
      resultId: entry.resultId,
      bank: entry.bank,
      response: entry.response ?? null,
    });

    queryClient.setQueryData(orpc.covers.detail.queryKey({ input: { id: held.id } }), held);

    return held;
  };

  const forget = (entry: Pending) => {
    localStorage.removeItem(storageKey(entry.coverId));
    setPending(null);
  };

  /** The terminal's answer as text; a call that failed is an answer too, of an unknown outcome. */
  const ask = async (bank: Bank) =>
    JSON.stringify(
      (await settle(config, bank, device).catch((error: unknown) => {
        onError(messageOf(error));

        return { error: messageOf(error), outcome: UNKNOWN };
      })) ?? null,
    );

  const fetchTerminal = (bank: Bank) => {
    if (cover.status === 'confirm') return;

    if (pending) {
      onError('Өмнөх терминалын үр дүнг эхлээд хадгална уу');

      return;
    }

    void alone(async () => {
      await saveCounts();

      const booked: Pending = { coverId: cover.id, resultId: crypto.randomUUID(), bank };

      localStorage.setItem(storageKey(cover.id), JSON.stringify(booked));
      setPending(booked);
      await persist(booked);

      const answered: Pending = { ...booked, response: await ask(bank) };

      setPending(answered);

      try {
        localStorage.setItem(storageKey(cover.id), JSON.stringify(answered));
      } catch (error) {
        onError(`Хариуг браузерт нөөцөлж чадсангүй: ${messageOf(error)}`);
      }

      await persist(answered);
      forget(answered);
      toast({ description: 'Терминалын хариу хадгалагдлаа' });
    });
  };

  const retryPending = () =>
    void alone(async () => {
      if (!pending) return;

      // Booking it again changes nothing, and answers with what the hub holds.
      const held = await persist({ ...pending, response: undefined });

      if (!answeredOn(held, pending)) {
        await persist({
          ...pending,
          response:
            pending.response ??
            JSON.stringify({
              error: 'Browser closed before the terminal response was recorded',
              outcome: UNKNOWN,
            }),
        });
        toast({ description: 'Терминалын үр дүн хадгалагдлаа' });
      }

      forget(pending);
    });

  return { fetchTerminal, retryPending, busy, pending };
};

export type TerminalFetch = ReturnType<typeof useTerminalFetch>;
