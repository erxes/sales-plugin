import { contactQueries } from '@erxes/core-contract/client';
import { IconPlus } from '@tabler/icons-react';
import { ContactLink, cn, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { CompanyPicker, CustomerPicker } from './pickers.tsx';

type ContactType = 'customer' | 'company';

const CONTENT_TYPES = { customer: 'core:customer', company: 'core:company' } as const;

/** A core customer or company: its avatar and name; a click opens it in core's side panel. */
export const Contact = ({ type, id }: { type: ContactType; id: string }) => (
  <ContactLink contentType={CONTENT_TYPES[type]} contentId={id} contacts={contactQueries} />
);

/**
 * A deal's customer or company in its panel row, drawn as core's contact links are: the contact,
 * then a muted button that shows on hover to change it; with none, "+ Add customer".
 */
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

  const add =
    type === 'customer' ? t('add-customer', 'Add customer') : t('add-company', 'Add company');

  // Outside erxes nothing opens a contact: the picker shows the name.
  if (value && !canOpen) {
    return <Picker variant="field" disabled={disabled} value={value} onChange={onChange} />;
  }

  return (
    <div className="group/relations flex min-h-7 min-w-0 items-center gap-1 px-1">
      {value && (
        <div className="flex min-w-0 overflow-hidden">
          <Contact type={type} id={value} />
        </div>
      )}
      {!value && disabled && (
        <span className="px-1 text-xs text-muted-foreground">
          {t('not-specified', 'Not specified')}
        </span>
      )}
      {!disabled && (
        <Picker
          variant="relation"
          className={cn(
            value &&
              'opacity-0 group-hover/relations:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100',
          )}
          value={value}
          onChange={onChange}
          label={value ? undefined : add}
          display={
            <>
              <IconPlus aria-hidden="true" />
              {value ? (
                <span className="sr-only">{t('change', 'Change')}</span>
              ) : (
                <span className="font-normal">{add}</span>
              )}
            </>
          }
        />
      )}
    </div>
  );
};
