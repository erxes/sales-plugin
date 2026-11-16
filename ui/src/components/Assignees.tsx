import { memberQueries } from '@erxes/core-contract/client';
import { IconPlus } from '@tabler/icons-react';
import { cn, MemberLink, useOpenRecord } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { MembersPicker } from './pickers.tsx';

/**
 * A record's assignees in its panel row, drawn as core's owner field is: each member a chip that
 * opens them in core's side panel, then a muted button that shows on hover to change them; with
 * none, "+ Add assignee".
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
  const { canOpen } = useOpenRecord();
  const add = t('add-assignee', 'Add assignee');

  // Outside erxes nothing opens a member: the picker shows the names.
  if (!canOpen) {
    return <MembersPicker variant="field" disabled={disabled} value={value} onChange={onChange} />;
  }

  return (
    <div className="group/relations flex min-h-7 min-w-0 flex-wrap items-center gap-1 px-1">
      {value.map((id) => (
        <div key={id} className="flex min-w-0 overflow-hidden">
          <MemberLink memberId={id} members={memberQueries} />
        </div>
      ))}
      {!value.length && disabled && (
        <span className="px-1 text-xs text-muted-foreground">{t('nobody', 'Nobody')}</span>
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
