import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { Input } from '@/components/ui/input';
import { onError, toast } from '@/components/ui/use-toast';
import { useSyncStatus } from '@/hooks/useSyncStatus';
import { dayInput, startOfDay } from '@/lib/dates';
import { orpc } from '@/lib/orpc';
import { cn } from '@/lib/utils';
import { SettingsButton } from './components/Button';

/** Sends what the hub holds to erxes now, the ones erxes refused included. */
export const SyncOrders = () => {
  const queryClient = useQueryClient();

  const send = useMutation(
    orpc.sync.now.mutationOptions({
      onSuccess: async () => {
        toast({ variant: 'success', description: 'Захиалгыг erxes руу илгээлээ' });
        await queryClient.invalidateQueries({ queryKey: orpc.sync.key() });
      },
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <SettingsButton loading={send.isPending} onClick={() => send.mutate({})}>
      Захиалга илгээх
    </SettingsButton>
  );
};

const Stat = ({ label, value, alert }: { label: string; value: number; alert?: boolean }) => (
  <div
    className={cn('rounded-lg border bg-background px-3 py-2', alert && 'border-destructive/40')}
  >
    <div className="text-[11px] text-muted-foreground">{label}</div>
    <div className={cn('text-sm font-semibold tabular-nums', alert && 'text-destructive')}>
      {value}
    </div>
  </div>
);

/** What the hub still has to send to erxes, and what erxes refused and why. */
export const SyncState = () => {
  const { data } = useSyncStatus();
  const refused = data?.refused ?? [];

  return (
    <div className="space-y-2">
      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
        <Stat label="Илгээх" value={data?.pending ?? 0} />
        <Stat label="Илгээсэн" value={data?.synced ?? 0} />
        <Stat label="Татгалзсан" value={refused.length} alert={refused.length > 0} />
        <Stat label="Хаалт" value={data?.coversWaiting ?? 0} />
      </div>
      {refused.length > 0 && (
        <ul className="space-y-1 rounded-lg bg-destructive/5 px-3 py-2 text-[11px] text-destructive">
          {refused.map((one) => (
            <li key={one.id}>
              <span className="font-semibold tabular-nums">{one.number}</span>: {one.error}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
};

/**
 * Deletes orders erxes already has, paid before a day, to keep the hub small: for admins. The
 * hub keeps the ones a cash-up still has to count.
 */
export const DeleteOrders = () => {
  const [before, setBefore] = useState(() => dayInput(new Date(Date.now() - 30 * 86_400_000)));

  const remove = useMutation(
    orpc.sync.deleteOrders.mutationOptions({
      onSuccess: ({ deleted }) =>
        toast({ variant: 'success', description: `${deleted} захиалга устгалаа` }),
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <>
      <Input
        id="delete-before"
        type="date"
        className="h-8 w-40 text-[13px]"
        value={before}
        onChange={(event) => setBefore(event.target.value)}
      />
      <SettingsButton
        disabled={!before}
        loading={remove.isPending}
        onClick={() => remove.mutate({ before: startOfDay(before) })}
      >
        Захиалга цэвэрлэх
      </SettingsButton>
    </>
  );
};
