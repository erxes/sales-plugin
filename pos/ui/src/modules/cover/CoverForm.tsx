import { useMutation, useQueryClient } from '@tanstack/react-query';
import { AlarmCheckIcon } from 'lucide-react';
import { useState } from 'react';
import { useNavigate } from 'react-router';
import { Button } from '@/components/ui/button';
import { ScrollArea } from '@/components/ui/scroll-area';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { orpc } from '@/lib/orpc';
import type { Cover } from '@/lib/types';
import { CoverAmounts } from './CoverAmounts';
import { CoverDates } from './CoverDates';
import { countedDetails, countingOf, typesOf } from './coverDetails';
import { hasSettled, settlingBanks, terminalNoteId } from './settled';
import { useTerminalFetch } from './useTerminalFetch';

/** Counts the sales up to an end into the cash-up `id` names, or into a new one. */
export const useFetchAmounts = (id: string | undefined, onFetched: (cover: Cover) => void) => {
  const queryClient = useQueryClient();

  return useMutation({
    mutationFn: (endAt: Date) => orpc.covers.fetchAmounts.call({ id, endAt }),
    onSuccess: async (cover) => {
      queryClient.setQueryData(orpc.covers.detail.queryKey({ input: { id: cover.id } }), cover);
      await queryClient.invalidateQueries({ queryKey: orpc.covers.list.key() });
      onFetched(cover);
    },
    onError: ({ message }) => onError(message),
  });
};

/**
 * A cash-up being counted: its end, what the sales up to it came to, and what the cashier
 * counted. Fetching the amounts again starts every type but cash at what was sold, as the old
 * client did. Save needs each bank's terminal settled. A confirmed cash-up only shows.
 */
export const CoverForm = ({ cover }: { cover: Cover }) => {
  const { config, currency } = useConfig();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [counting, setCounting] = useState(() => countingOf(cover, currency));
  const [checked, setChecked] = useState(false);
  const types = typesOf(config, cover);

  const saveCounts = async () => {
    const saved = await orpc.covers.save.call({
      id: cover.id,
      description: counting.description || null,
      details: countedDetails(types, counting, currency),
    });

    queryClient.setQueryData(orpc.covers.detail.queryKey({ input: { id: saved.id } }), saved);
  };

  const terminal = useTerminalFetch(cover, saveCounts);

  const amounts = useFetchAmounts(cover.id, (found) =>
    setCounting((typed) => ({ ...typed, counted: countingOf(found, currency).counted })),
  );

  const save = useMutation({
    mutationFn: saveCounts,
    onSuccess: async () => {
      toast({ description: 'Хаалт хадгалагдлаа' });
      await queryClient.invalidateQueries({ queryKey: orpc.covers.list.key() });
      void navigate('/cover');
    },
    onError: ({ message }) => onError(message),
  });

  const disabled = cover.status === 'confirm' || terminal.busy;

  /** Saves once every bank's terminal has settled; else shows the one still missing. */
  const onSave = () => {
    const missing = settlingBanks(config, types).find((bank) => !hasSettled(cover, bank));

    setChecked(true);

    if (missing) document.getElementById(terminalNoteId(missing))?.focus();
    else save.mutate();
  };

  return (
    <div className="flex-auto overflow-hidden">
      <ScrollArea className="h-full max-h-full px-5 py-4">
        <div className="flex items-start justify-between">
          <CoverDates
            beginAt={cover.beginAt}
            endAt={cover.endAt}
            disabled={disabled}
            loading={amounts.isPending}
            onFetch={amounts.mutate}
          />
          <Button className="mt-4" loading={save.isPending} disabled={disabled} onClick={onSave}>
            <AlarmCheckIcon className="mr-1 h-4 w-4 -translate-x-1" />
            Хадгалах
          </Button>
        </div>
        <CoverAmounts
          cover={cover}
          types={types}
          counting={counting}
          onCounting={setCounting}
          disabled={disabled}
          checked={checked}
          terminal={terminal}
        />
      </ScrollArea>
    </div>
  );
};
