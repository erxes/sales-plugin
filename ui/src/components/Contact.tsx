import { contactQueries } from '@erxes/core-contract/client';
import { IconPencil } from '@tabler/icons-react';
import { ContactLink, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CompanyPicker, CustomerPicker } from './pickers.tsx';

type ContactType = 'customer' | 'company';

const CONTENT_TYPES = { customer: 'core:customer', company: 'core:company' } as const;

/** A core customer or company: its avatar and name; a click opens it in core's side panel. */
export const Contact = ({ type, id }: { type: ContactType; id: string }) => (
  <ContactLink contentType={CONTENT_TYPES[type]} contentId={id} contacts={contactQueries} />
);

/** A deal's customer or company, edited where the plain fields are. */
export const ContactField = ({
  type,
  value,
  onChange,
  disabled,
}: {
  type: ContactType;
  value: string | null;
  onChange: (id: string | null) => void;
  disabled: boolean;
}) => {
  const { t } = useTranslation('sales');
  const { canOpen } = useOpenRecord();
  const Picker = type === 'customer' ? CustomerPicker : CompanyPicker;

  // Outside erxes nothing opens a contact: the picker shows the name.
  if (!value || !canOpen) {
    return (
      <Picker
        variant="ghost"
        className="w-full"
        disabled={disabled}
        value={value}
        onChange={onChange}
      />
    );
  }

  return (
    <span className="flex h-8 min-w-0 items-center gap-1 px-2">
      <Contact type={type} id={value} />
      {!disabled && (
        <Picker
          variant="ghost"
          className="ml-auto size-7 flex-none justify-center px-0 text-muted-foreground"
          value={value}
          onChange={onChange}
          display={
            <>
              <IconPencil className="size-3.5" />
              <span className="sr-only">{t('change', 'Change')}</span>
            </>
          }
        />
      )}
    </span>
  );
};
