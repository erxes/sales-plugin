import { Button, Form, Sheet, Spinner } from 'erxes-ui';
import { useForm } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { z } from 'zod';
import { checkWith } from '~/lib/formCheck.ts';
import { TextSetting } from './SettingsFields.tsx';

/**
 * A form of one name in a sheet: a new board, a renamed one, a new pipeline
 * or POS, whose settings page opens once it is saved. The name is a setting,
 * so its label sits above the box, as on the settings pages; the API's error
 * shows in a toast (`useMutationHandlers`).
 */
export const NameSheet = ({
  title,
  initial = '',
  saving,
  onSave,
  onClose,
}: {
  title: string;
  initial?: string;
  saving: boolean;
  onSave: (name: string) => void;
  onClose: () => void;
}) => {
  const { t } = useTranslation('sales');

  const form = useForm<{ name: string }>({
    defaultValues: { name: initial },
    resolver: checkWith(
      z.object({ name: z.string().trim().min(1, t('name-needed', 'A name is needed')).max(200) }),
    ),
  });

  return (
    <Sheet open onOpenChange={(open) => !open && onClose()}>
      <Sheet.View size="lg">
        <Form {...form}>
          <form
            noValidate
            className="flex h-full min-h-0 flex-col"
            onSubmit={(event) => void form.handleSubmit(({ name }) => onSave(name.trim()))(event)}
          >
            <Sheet.Header>
              <Sheet.Title>{title}</Sheet.Title>
              <Sheet.Description className="sr-only">{title}</Sheet.Description>
              <Sheet.Close />
            </Sheet.Header>
            <Sheet.Content className="min-h-0 flex-1 overflow-y-auto">
              <TextSetting control={form.control} name="name" label={t('name', 'Name')} />
            </Sheet.Content>
            <Sheet.Footer className="flex items-center justify-end">
              <Button type="button" variant="ghost" onClick={onClose}>
                {t('cancel', 'Cancel')}
              </Button>
              <Button type="submit" disabled={saving}>
                {saving && <Spinner size="sm" />}
                {t('save', 'Save')}
              </Button>
            </Sheet.Footer>
          </form>
        </Form>
      </Sheet.View>
    </Sheet>
  );
};
