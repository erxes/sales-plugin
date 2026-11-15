import {
  IconLayoutBottombar,
  IconLayoutNavbar,
  IconPlus,
  IconPrinter,
  IconTrash,
} from '@tabler/icons-react';
import { Button, Textarea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { FormRow } from '~/components/FormSheet.tsx';
import { TeamSelect } from '~/components/teamPickers.tsx';
import type { PrintRule } from '~/lib/types.ts';

type Group = PrintRule['groups'][number];

/** One slip's team: the lines placed in this branch and department. */
const GroupRow = ({
  group,
  onChange,
  onRemove,
}: {
  group: Group;
  onChange: (group: Group) => void;
  onRemove: () => void;
}) => {
  const { t } = useTranslation('sales');

  return (
    <span className="flex items-center gap-2">
      <TeamSelect
        kind="branch"
        variant="outline"
        className="flex-1"
        value={group.branchId}
        onChange={(branchId) => onChange({ ...group, branchId })}
      />
      <TeamSelect
        kind="department"
        variant="outline"
        className="flex-1"
        value={group.departmentId}
        onChange={(departmentId) => onChange({ ...group, departmentId })}
      />
      <Button
        type="button"
        variant="ghost"
        size="icon"
        aria-label={t('remove', 'Remove')}
        onClick={onRemove}
      >
        <IconTrash className="size-4" />
      </Button>
    </span>
  );
};

/** The slips the stage prints: their header and footer, and one slip per group. */
export const PrintFields = ({
  value,
  onChange,
}: {
  value: PrintRule;
  onChange: (print: PrintRule) => void;
}) => {
  const { t } = useTranslation('sales');
  const set = (patch: Partial<PrintRule>) => onChange({ ...value, ...patch });

  return (
    <div className="flex flex-col gap-1">
      <div className="flex flex-col gap-1">
        <FormRow id="print-header" label={t('slip-header', 'Header')} icon={IconLayoutNavbar}>
          <Textarea
            id="print-header"
            maxLength={2000}
            value={value.headerText}
            onChange={(event) => set({ headerText: event.target.value })}
          />
        </FormRow>
        <FormRow id="print-footer" label={t('slip-footer', 'Footer')} icon={IconLayoutBottombar}>
          <Textarea
            id="print-footer"
            maxLength={2000}
            value={value.footerText}
            onChange={(event) => set({ footerText: event.target.value })}
          />
        </FormRow>
      </div>
      <FormRow
        label={t('slip-groups', 'A slip for each')}
        hint={t(
          'slip-groups-hint',
          'With none, a slip for each branch and department the lines went to.',
        )}
        icon={IconPrinter}
      >
        <span className="flex flex-col gap-2">
          {value.groups.map((group, index) => (
            <GroupRow
              key={`${group.branchId}-${group.departmentId}-${String(index)}`}
              group={group}
              onChange={(next) => set({ groups: value.groups.with(index, next) })}
              onRemove={() => set({ groups: value.groups.toSpliced(index, 1) })}
            />
          ))}
          <span>
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() =>
                set({ groups: [...value.groups, { branchId: null, departmentId: null }] })
              }
            >
              <IconPlus className="size-4" />
              {t('add-slip-group', 'Add slip')}
            </Button>
          </span>
        </span>
      </FormRow>
    </div>
  );
};
