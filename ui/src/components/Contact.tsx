import { contactQueries, contactSearchQueries } from '@erxes/core-contract/client';
import { ContactLink, ContactRelationInput, type TContactKind } from 'erxes-ui';
import { useId } from 'react';

const CONTENT_TYPES = { customer: 'core:customer', company: 'core:company' } as const;

/** A core customer or company: its avatar and name; a click opens it in core's side panel. */
export const Contact = ({ type, id }: { type: TContactKind; id: string }) => (
  <ContactLink contentType={CONTENT_TYPES[type]} contentId={id} contacts={contactQueries} />
);

/** The customer and company a record is for, under its name: each opens in core's panel. */
export const ContactLinks = ({
  customerId,
  companyId,
}: {
  customerId: string | null;
  companyId: string | null;
}) => (
  <>
    {customerId && <Contact type="customer" id={customerId} />}
    {companyId && <Contact type="company" id={companyId} />}
  </>
);

/**
 * A deal's customer or company, in its panel row or its form: erxes-ui's contact field, as core's
 * own panels draw it. The contact opens in core's side panel; the rest of the row changes it.
 */
export const ContactField = ({
  type,
  value,
  onChange,
  disabled = false,
}: {
  type: TContactKind;
  value: string | null;
  onChange: (id: string | null) => void;
  disabled?: boolean;
}) => {
  const scope = useId();

  return (
    <ContactRelationInput
      kind={type}
      value={value ? [value] : []}
      multiple={false}
      scope={`sales-contact.${scope}`}
      contacts={contactQueries}
      contactSearch={contactSearchQueries}
      onValueChange={disabled ? undefined : ([next]) => onChange(next ?? null)}
    />
  );
};
