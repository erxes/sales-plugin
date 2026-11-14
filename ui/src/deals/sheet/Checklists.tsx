import { IconTrash } from '@tabler/icons-react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Button, Checkbox, Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useMutationHandlers } from '../../lib/mutations.ts';
import type { Checklist } from '../../lib/types.ts';
import { orpc } from '../../orpc.ts';

/** A one-line form that clears itself once sent. */
const AddLine = ({
  label,
  onAdd,
  disabled,
}: {
  label: string;
  onAdd: (text: string) => void;
  disabled: boolean;
}) => {
  const [text, setText] = useState('');

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();

        if (!text.trim()) return;

        onAdd(text);
        setText('');
      }}
    >
      <Input
        aria-label={label}
        placeholder={label}
        disabled={disabled}
        value={text}
        className="h-8"
        onChange={(event) => setText(event.target.value)}
      />
    </form>
  );
};

const ChecklistBlock = ({ checklist, disabled }: { checklist: Checklist; disabled: boolean }) => {
  const { t } = useTranslation('sales');
  const handlers = useMutationHandlers([orpc.checklists.key()]);
  const addItems = useMutation(orpc.checklists.addItems.mutationOptions(handlers));
  const updateItem = useMutation(orpc.checklists.updateItem.mutationOptions(handlers));
  const removeItem = useMutation(orpc.checklists.removeItem.mutationOptions(handlers));
  const remove = useMutation(orpc.checklists.remove.mutationOptions(handlers));
  const total = checklist.items.length;

  return (
    <div className="flex flex-col gap-1.5 rounded-lg border p-3">
      <span className="flex items-center gap-2">
        <span className="flex-1 text-sm font-medium">{checklist.title}</span>
        <span className="text-xs tabular-nums text-muted-foreground">
          {checklist.checked}/{total}
        </span>
        <Button
          variant="ghost"
          size="icon"
          disabled={disabled}
          aria-label={t('remove-checklist', 'Remove {{title}}', { title: checklist.title })}
          onClick={() => remove.mutate({ id: checklist.id })}
        >
          <IconTrash className="size-4" />
        </Button>
      </span>
      {total > 0 && (
        <span className="h-1 overflow-hidden rounded-full bg-muted">
          <span
            className="block h-full w-(--done) bg-primary transition-all"
            style={{ '--done': `${(checklist.checked / total) * 100}%` }}
          />
        </span>
      )}
      {checklist.items.map((item) => (
        <span key={item.id} className="group flex items-center gap-2 text-sm">
          <Checkbox
            checked={item.checked}
            disabled={disabled}
            aria-label={item.content}
            onCheckedChange={(checked) => updateItem.mutate({ id: item.id, checked: checked })}
          />
          <span className={item.checked ? 'flex-1 text-muted-foreground line-through' : 'flex-1'}>
            {item.content}
          </span>
          <Button
            variant="ghost"
            size="icon"
            className="opacity-0 group-hover:opacity-100 focus-visible:opacity-100"
            disabled={disabled}
            aria-label={t('remove-item', 'Remove {{item}}', { item: item.content })}
            onClick={() => removeItem.mutate({ id: item.id })}
          >
            <IconTrash className="size-3.5" />
          </Button>
        </span>
      ))}
      <AddLine
        label={t('add-item', 'Add an item')}
        disabled={disabled}
        onAdd={(content) => addItems.mutate({ checklistId: checklist.id, content })}
      />
    </div>
  );
};

/** The deal's checklists: tick items, add items (one per line) and lists. */
export const Checklists = ({ dealId, disabled }: { dealId: string; disabled: boolean }) => {
  const { t } = useTranslation('sales');
  const lists = useQuery(orpc.checklists.list.queryOptions({ input: { dealId } }));

  const create = useMutation(
    orpc.checklists.create.mutationOptions(useMutationHandlers([orpc.checklists.key()])),
  );

  return (
    <section className="flex flex-col gap-2" aria-labelledby="deal-checklists">
      <h3 id="deal-checklists" className="text-sm font-semibold">
        {t('checklists', 'Checklists')}
      </h3>
      {lists.data?.map((checklist) => (
        <ChecklistBlock key={checklist.id} checklist={checklist} disabled={disabled} />
      ))}
      <AddLine
        label={t('new-checklist', 'New checklist')}
        disabled={disabled}
        onAdd={(title) => create.mutate({ dealId, title })}
      />
    </section>
  );
};
