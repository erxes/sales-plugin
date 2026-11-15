import { IconTrash } from '@tabler/icons-react';
import { useMutation } from '@tanstack/react-query';
import { Button, Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { SettingsSection } from '~/components/SettingsPage.tsx';
import { useMutationHandlers } from '~/lib/mutations.ts';
import type { Label } from '~/lib/types.ts';
import { orpc } from '~/orpc.ts';

/**
 * The pipeline's labels: add with a colour, remove (it comes off every deal).
 * Each label is its own record, so adding and removing act at once, outside
 * the pipeline's form.
 */
export const LabelsEditor = ({ pipelineId, labels }: { pipelineId: string; labels: Label[] }) => {
  const { t } = useTranslation('sales');
  const [name, setName] = useState('');
  const [color, setColor] = useState('#3b82f6');
  const handlers = useMutationHandlers([orpc.pipelines.key()]);
  const create = useMutation(orpc.labels.create.mutationOptions(handlers));
  const remove = useMutation(orpc.labels.remove.mutationOptions(handlers));

  return (
    <SettingsSection
      title={t('labels', 'Labels')}
      description={t('labels-hint', 'Labels mark deals in this pipeline; they save at once.')}
    >
      {labels.map((label) => (
        <span key={label.id} className="flex items-center gap-2 text-sm">
          <span
            className="size-3 rounded-full bg-(--label-color)"
            style={{ '--label-color': label.color }}
          />
          <span className="flex-1">{label.name}</span>
          <Button
            variant="ghost"
            size="icon"
            aria-label={t('remove-label', 'Remove {{name}}', { name: label.name })}
            onClick={() => remove.mutate({ id: label.id })}
          >
            <IconTrash className="size-4" />
          </Button>
        </span>
      ))}
      <form
        className="flex items-center gap-2"
        onSubmit={(event) => {
          event.preventDefault();
          create.mutate({ pipelineId, name: name.trim(), color }, { onSuccess: () => setName('') });
        }}
      >
        <Input
          type="color"
          aria-label={t('label-color', 'Label colour')}
          className="h-8 w-10"
          value={color}
          onChange={(event) => setColor(event.target.value)}
        />
        <Input
          aria-label={t('label-name', 'Label name')}
          placeholder={t('new-label', 'New label')}
          className="h-8 flex-1"
          maxLength={100}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
        <Button
          type="submit"
          size="sm"
          variant="outline"
          disabled={!name.trim() || create.isPending}
        >
          {t('add', 'Add')}
        </Button>
      </form>
    </SettingsSection>
  );
};
