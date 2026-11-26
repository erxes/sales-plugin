import { useRef, useState } from 'react';
import { onError } from '@/components/ui/use-toast';

const DELAY = 700;

export type AutosaveState = 'idle' | 'saving' | 'saved';

const messageOf = (error: unknown) => (error instanceof Error ? error.message : String(error));

/**
 * Saves a while after the last change, as erxes 3.0's cash-up does. Saves run one after another,
 * so an older one never lands after a newer: `saveNow` saves at once, `flush` saves now only what
 * still waits for the timer. A save waiting when the form closes still runs.
 */
export const useAutosave = (save: () => Promise<void>) => {
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const chain = useRef<Promise<void> | null>(null);
  const [state, setState] = useState<AutosaveState>('idle');

  const saveNow = () => {
    clearTimeout(timer.current);
    timer.current = undefined;

    const next = (chain.current ?? Promise.resolve()).catch(() => undefined).then(save);

    chain.current = next;

    return next;
  };

  const schedule = () => {
    clearTimeout(timer.current);

    timer.current = setTimeout(() => {
      setState('saving');
      saveNow().then(
        () => setState('saved'),
        (error: unknown) => {
          setState('idle');
          onError(messageOf(error));
        },
      );
    }, DELAY);
  };

  const flush = () =>
    timer.current === undefined
      ? (chain.current ?? Promise.resolve()).catch(() => undefined)
      : saveNow();

  return { state, schedule, saveNow, flush };
};
