import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useAtom } from 'jotai';
import { SettingsIcon } from 'lucide-react';
import { useState } from 'react';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { RadioGroup, RadioGroupItem } from '@/components/ui/radio-group';
import { onError, toast } from '@/components/ui/use-toast';
import { useConfig } from '@/hooks/useConfig';
import { MODE_LABELS, MODES, type Mode } from '@/lib/constants';
import { dayInput, formatDate, startOfDay } from '@/lib/dates';
import { orpc } from '@/lib/orpc';
import { HeaderLayout } from '@/modules/header/HeaderLayout';
import { modeAtom } from '@/store/ui.store';
import { SettingsButton } from './components/Button';
import { FetchRemainders } from './FetchRemainders';
import { SyncConfig } from './SyncConfig';

const isMode = (value: string): value is Mode => MODES.some((mode) => mode === value);

const Section = ({ title, children }: { title: string; children: React.ReactNode }) => (
  <section className="space-y-3 rounded-lg border p-4">
    <h2 className="font-bold">{title}</h2>
    {children}
  </section>
);

/** What the hub still has to send to erxes, and what erxes refused. */
const SyncOrders = () => {
  const queryClient = useQueryClient();
  const { data } = useQuery({ ...orpc.sync.status.queryOptions(), refetchInterval: 10_000 });

  const send = useMutation(
    orpc.sync.now.mutationOptions({
      onSuccess: async () => {
        toast({ description: 'Илгээлээ' });
        await queryClient.invalidateQueries({ queryKey: orpc.sync.key() });
      },
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <>
      <div className="flex flex-wrap gap-2 text-sm">
        <Badge variant="secondary">Илгээх: {data?.pending ?? 0}</Badge>
        <Badge variant="secondary">Илгээсэн: {data?.synced ?? 0}</Badge>
        <Badge variant={data?.refused.length ? 'destructive' : 'secondary'}>
          Татгалзсан: {data?.refused.length ?? 0}
        </Badge>
        <Badge variant="secondary">Хаалт: {data?.coversWaiting ?? 0}</Badge>
      </div>
      {(data?.refused ?? []).map((one) => (
        <p key={one.id} className="text-sm text-destructive">
          {one.number}: {one.error}
        </p>
      ))}
      <SettingsButton loading={send.isPending} onClick={() => send.mutate({})}>
        Захиалга илгээх
      </SettingsButton>
    </>
  );
};

/** Deletes orders erxes already has, paid before a day, to keep the hub small. */
const DeleteOrders = () => {
  const [before, setBefore] = useState(() => dayInput(new Date(Date.now() - 30 * 86_400_000)));

  const remove = useMutation(
    orpc.sync.deleteOrders.mutationOptions({
      onSuccess: ({ deleted }) => toast({ description: `${deleted} захиалга устгалаа` }),
      onError: ({ message }) => onError(message),
    }),
  );

  return (
    <div className="flex items-end gap-2">
      <div className="space-y-1">
        <Label htmlFor="delete-before">Энэ өдрөөс өмнөх</Label>
        <Input
          id="delete-before"
          type="date"
          value={before}
          onChange={(event) => setBefore(event.target.value)}
        />
      </div>
      <SettingsButton
        className="w-auto px-4"
        loading={remove.isPending}
        onClick={() => remove.mutate({ before: startOfDay(before) })}
      >
        Устгах
      </SettingsButton>
    </div>
  );
};

/** The device's layout, the POS's sync and the hub's housekeeping. */
export const SettingsPage = () => {
  const [mode, setMode] = useAtom(modeAtom);
  const { config } = useConfig();

  return (
    <>
      <HeaderLayout>
        <span className="inline-flex items-end text-sm font-semibold">
          <SettingsIcon className="mr-1" />
          Тохиргоо
        </span>
      </HeaderLayout>
      <div className="flex-auto overflow-y-auto">
        <div className="mx-auto grid max-w-3xl gap-4 p-4">
          <Section title="Харагдах байдал">
            <RadioGroup
              className="flex gap-6"
              value={mode}
              onValueChange={(value) => isMode(value) && setMode(value)}
            >
              {MODES.map((one) => (
                <div className="flex items-center space-x-2" key={one}>
                  <RadioGroupItem value={one} id={`mode-${one}`} />
                  <Label htmlFor={`mode-${one}`}>{MODE_LABELS[one]}</Label>
                </div>
              ))}
            </RadioGroup>
          </Section>
          <Section title="Тохиргоо татах">
            <p className="text-sm text-black/60">
              Сүүлд татсан: {formatDate(config.pos.lastSyncedAt)}
            </p>
            <SyncConfig>Sync Config</SyncConfig>
            <a
              className="block text-sm text-primary underline"
              href={config.settingsUrl}
              target="_blank"
              rel="noreferrer"
            >
              erxes дээрх тохиргоо руу очих
            </a>
          </Section>
          {config.pos.showRemainder && (
            <Section title="Үлдэгдэл">
              <FetchRemainders />
            </Section>
          )}
          <Section title="Захиалга илгээх">
            <SyncOrders />
          </Section>
          <Section title="Хуучин захиалга устгах">
            <DeleteOrders />
          </Section>
        </div>
      </div>
    </>
  );
};
