import { IconPlus, IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { patched, without } from '../../lib/list.ts';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { PosDetail } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';
import { type SlotDraft, slotsOf } from './posDraft.ts';

const SlotRow = ({
  slot,
  onChange,
  onRemove,
}: {
  slot: SlotDraft;
  onChange: (patch: Partial<SlotDraft>) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <span className="flex items-center gap-2">
      <Input
        aria-label={t('slot-code', 'Table code')}
        placeholder={t('slot-code-example', 'Code, e.g. T1')}
        className="h-8 w-32"
        required
        maxLength={50}
        value={slot.code}
        onChange={(event) => onChange({ code: event.target.value })}
      />
      <Input
        aria-label={t('slot-name', 'Table name')}
        placeholder={t('slot-name-example', 'Name, e.g. Window')}
        className="h-8 flex-1"
        maxLength={200}
        value={slot.name ?? ''}
        onChange={(event) => onChange({ name: event.target.value || null })}
      />
      <Button
        variant="ghost"
        size="icon"
        aria-label={t('remove-slot', 'Remove {{name}}', { name: slot.code })}
        onClick={onRemove}
      >
        <IconTrash className="size-4" />
      </Button>
    </span>
  );
};

const codesUnique = (slots: SlotDraft[]) =>
  new Set(slots.map((slot) => slot.code.trim())).size === slots.length;

/** The tables or seats orders are taken for, each with a unique code. */
export const SlotsEditor = ({ pos }: { pos: PosDetail }) => {
  const { t } = useTranslation('sales');
  const [slots, setSlots] = useState(() => slotsOf(pos.slots));

  const save = useMutation(
    orpc.pos.setSlots.mutationOptions(useMutationHandlers([orpc.pos.key()])),
  );

  const unique = codesUnique(slots);

  return (
    <form
      className="flex max-w-2xl flex-col gap-2"
      onSubmit={(event) => {
        event.preventDefault();
        save.mutate({ posId: pos.id, slots }, { onSuccess: (saved) => setSlots(slotsOf(saved)) });
      }}
    >
      <p className="text-sm text-muted-foreground">
        {t('slots-hint', 'Tables or seats the till takes orders for. Each code is unique.')}
      </p>
      {slots.map((slot, index) => (
        <SlotRow
          key={slot.id ?? `new-${index}`}
          slot={slot}
          onChange={(patch) => setSlots(patched(slots, index, patch))}
          onRemove={() => setSlots(without(slots, index))}
        />
      ))}
      {!unique && (
        <p role="alert" className="text-sm text-destructive">
          {t('slot-codes-repeat', 'Two tables have the same code.')}
        </p>
      )}
      <span className="flex gap-2">
        <Button
          type="button"
          variant="outline"
          size="sm"
          onClick={() => setSlots([...slots, { code: '' }])}
        >
          <IconPlus className="size-4" />
          {t('add-slot', 'Add table')}
        </Button>
        <Button
          type="submit"
          size="sm"
          className="ml-auto"
          disabled={save.isPending || !unique || slots.some((slot) => !slot.code.trim())}
        >
          {save.isPending && <Spinner size="sm" />}
          {t('save-tables', 'Save tables')}
        </Button>
      </span>
    </form>
  );
};
