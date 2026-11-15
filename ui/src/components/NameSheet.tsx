import { Input } from 'erxes-ui';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { FIELD_ICONS } from '~/lib/fieldIcons.ts';
import { FormRow, FormSheet } from './FormSheet.tsx';

/** A form of one name in the side panel: a new board, a renamed one, a new POS. */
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
  const [name, setName] = useState(initial);

  return (
    <FormSheet
      title={title}
      saving={saving}
      canSave={Boolean(name.trim())}
      onSave={() => onSave(name.trim())}
      onClose={onClose}
    >
      <FormRow id="name-sheet-name" label={t('name', 'Name')} icon={FIELD_ICONS.name} required>
        <Input
          id="name-sheet-name"
          required
          maxLength={200}
          value={name}
          onChange={(event) => setName(event.target.value)}
        />
      </FormRow>
    </FormSheet>
  );
};
