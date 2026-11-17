import { useTranslation } from 'react-i18next';
import { FormSection } from './FormSection.tsx';

/**
 * What another system was sent or answered, as JSON, under its error if it gave one. Long lines
 * wrap and the sheet scrolls, so a keyboard reaches all of it.
 */
export const JsonSection = ({
  title,
  value,
  error,
}: {
  title: string;
  value: unknown;
  error?: string | null;
}) => {
  const { t } = useTranslation('sales');

  return (
    <FormSection title={title}>
      {error && <p className="text-xs text-destructive-text">{error}</p>}
      <pre className="whitespace-pre-wrap break-all rounded-md bg-muted p-3 text-xs">
        {value === null || value === undefined
          ? t('no-response', 'No response yet')
          : JSON.stringify(value, null, 2)}
      </pre>
    </FormSection>
  );
};
