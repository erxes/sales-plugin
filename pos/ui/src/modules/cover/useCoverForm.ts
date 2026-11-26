import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState } from 'react';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { formatMoney } from '@/lib/money';
import { orpc } from '@/lib/orpc';
import type { Cover } from '@/lib/types';
import { type Counting, countedDetails, countingOf, typesOf } from './coverDetails';
import { hasSettled, settlingBanks, terminalNoteId } from './settled';
import { useAutosave } from './useAutosave';
import { useTerminalFetch } from './useTerminalFetch';

/** The tab with the banks' terminals. */
export const TERMINALS_TAB = 'terminals';

/**
 * Counts the sales up to an end into the cash-up `id` names, or into a new one. The hub sets the
 * cash-up's dates and what its orders took; the till names only the end. `before` runs first.
 */
export const useFetchAmounts = (
  id: string | undefined,
  onFetched: (cover: Cover) => void,
  before?: () => Promise<void>,
) => {
  const queryClient = useQueryClient();
  const { currency } = useConfig();

  return useMutation({
    mutationFn: async (endAt: Date) => {
      await before?.();

      return orpc.covers.fetchAmounts.call({ id, endAt });
    },
    onSuccess: async (cover) => {
      const total = cover.details.reduce((sum, detail) => sum + detail.expected, 0);

      queryClient.setQueryData(orpc.covers.detail.queryKey({ input: { id: cover.id } }), cover);
      toast({
        variant: 'success',
        title: 'Хаалтын дүн татагдлаа',
        description: `Системийн нийт дүн: ${formatMoney(total, currency)}`,
      });
      onFetched(cover);
      await queryClient.invalidateQueries({ queryKey: orpc.covers.list.key() });
    },
    onError: ({ message }) => onError(message),
  });
};

/**
 * A cash-up being counted. What the cashier types saves a while later, and only that: the
 * counts and the note (`covers.save`); its dates and what its orders took stay the hub's.
 * Fetching the amounts again starts every type but cash at what was sold, as the old client did.
 * Save needs each bank's terminal settled, then `onDone` runs.
 */
export const useCoverForm = (cover: Cover, onDone: () => void) => {
  const { config, currency } = useConfig();
  const queryClient = useQueryClient();
  const types = typesOf(config, cover);
  const [counting, setCounting] = useState(() => countingOf(cover, currency));
  const latest = useRef(counting);
  const [checked, setChecked] = useState(false);
  const [tab, setTab] = useState('detail');

  const saveCounts = async () => {
    const saved = await orpc.covers.save.call({
      id: cover.id,
      description: latest.current.description || null,
      details: countedDetails(types, latest.current, currency),
    });

    queryClient.setQueryData(orpc.covers.detail.queryKey({ input: { id: saved.id } }), saved);
  };

  const autosave = useAutosave(saveCounts);
  const terminal = useTerminalFetch(cover, autosave.saveNow);

  const keep = (next: Counting) => {
    latest.current = next;
    setCounting(next);
  };

  const amounts = useFetchAmounts(
    cover.id,
    (found) => keep({ ...latest.current, counted: countingOf(found, currency).counted }),
    autosave.flush,
  );

  const save = useMutation({
    mutationFn: autosave.saveNow,
    onSuccess: async () => {
      toast({ variant: 'success', description: 'Хаалт хадгалагдлаа' });
      await queryClient.invalidateQueries({ queryKey: orpc.covers.list.key() });
      onDone();
    },
    onError: ({ message }) => onError(message),
  });

  /** Saves once every bank's terminal has settled; else opens the one still missing. */
  const onSave = () => {
    const missing = settlingBanks(config, types).find((bank) => !hasSettled(cover, bank));

    setChecked(true);

    if (!missing) {
      save.mutate();

      return;
    }

    setTab(TERMINALS_TAB);
    requestAnimationFrame(() => document.getElementById(terminalNoteId(missing))?.focus());
  };

  return {
    types,
    counting,
    onCounting: (next: Counting) => {
      keep(next);
      autosave.schedule();
    },
    checked,
    tab,
    setTab,
    terminal,
    amounts,
    autosaveState: autosave.state,
    saving: save.isPending,
    onSave,
    locked: cover.status === 'confirm' || terminal.busy,
  };
};

export type CoverFormState = ReturnType<typeof useCoverForm>;
