import { Button, Dialog, Input, Label, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';

/** Asks for a name: a new board, a renamed one. */
export const NameDialog = ({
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
  const [name, setName] = useState(initial);

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <Dialog.Content className="max-w-md">
        <Dialog.Header>
          <Dialog.Title>{title}</Dialog.Title>
          <Dialog.Description className="sr-only">{title}</Dialog.Description>
        </Dialog.Header>
        <form
          className="flex flex-col gap-4"
          onSubmit={(event) => {
            event.preventDefault();

            if (name.trim()) onSave(name.trim());
          }}
        >
          <span className="flex flex-col gap-1.5">
            <Label htmlFor="name-dialog-name">{t('name', 'Name')}</Label>
            <Input
              id="name-dialog-name"
              required
              maxLength={200}
              value={name}
              onChange={(event) => setName(event.target.value)}
            />
          </span>
          <Dialog.Footer>
            <Button type="button" variant="outline" onClick={onClose}>
              {t('cancel', 'Cancel')}
            </Button>
            <Button type="submit" disabled={saving || !name.trim()}>
              {saving && <Spinner size="sm" />}
              {t('save', 'Save')}
            </Button>
          </Dialog.Footer>
        </form>
      </Dialog.Content>
    </Dialog>
  );
};
