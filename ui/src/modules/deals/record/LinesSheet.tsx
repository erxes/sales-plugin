import { Sheet } from 'erxes-ui';
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

/**
 * "All columns": the deal's lines over the whole screen, as the old deal sheet's expand view had
 * them. Every column needs the screen's width, which core's side panel doesn't have, so this is
 * the one sheet a deal opens: it holds the same tab (lines, the add row, totals and pay area), not
 * a form of its own. Closing it puts the tab back in the panel.
 */
export const LinesSheet = ({
  dealName,
  onClose,
  children,
}: {
  dealName: string;
  onClose: () => void;
  children: ReactNode;
}) => {
  const { t } = useTranslation('sales');

  return (
    <Sheet
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <Sheet.View className="left-2 sm:w-auto">
        <Sheet.Header>
          <Sheet.Title>{t('products-services', 'Products & services')}</Sheet.Title>
          <Sheet.Description>{dealName}</Sheet.Description>
          <Sheet.Close />
        </Sheet.Header>
        <div className="flex min-h-0 flex-1 flex-col bg-background">{children}</div>
      </Sheet.View>
    </Sheet>
  );
};
