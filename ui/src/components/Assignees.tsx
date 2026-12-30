import { IconPlus } from '@tabler/icons-react';
import { cn } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { Member } from './Member.tsx';
import { MembersPicker } from './pickers.tsx';

/**
 * A record's assignees in its panel row, drawn as core's owner field is: each member a chip that
 * opens their card, then a muted button that shows on hover to change them; with none,
 * "+ Add assignee".
 */
export const AssigneesField = ({
  value,
  onChange,
  disabled,
}: {
  value: string[];
  onChange: (ids: string[]) => void;
  disabled: boolean;
}) => {
  const { t } = useTranslation('sales');
  const add = t('add-assignee', 'Add assignee');

  return (
    <div className="group/relations flex min-h-9 min-w-0 flex-wrap items-center gap-1 px-1 py-1">
      {value.map((id) => (
        <Member key={id} id={id} />
      ))}
      {!value.length && disabled && (
        <span className="px-1 text-muted-foreground">{t('nobody', 'Nobody')}</span>
      )}
      {!disabled && (
        <MembersPicker
          variant="relation"
          className={cn(
            value.length > 0 &&
              'opacity-0 group-hover/relations:opacity-100 focus-visible:opacity-100 data-popup-open:opacity-100',
          )}
          value={value}
          onChange={onChange}
          label={value.length ? t('change-assignees', 'Change assignees') : add}
          display={
            <>
              <IconPlus aria-hidden="true" />
              {!value.length && <span className="font-normal">{add}</span>}
            </>
          }
        />
      )}
    </div>
  );
};
