import { Command as CommandPrimitive } from 'cmdk';
import { useAtomValue } from 'jotai';
import { CheckIcon, UsersIcon } from 'lucide-react';
import { Command, CommandEmpty, CommandItem, CommandList } from '@/components/ui/command';
import { Popover, PopoverTrigger } from '@/components/ui/popover';
import { useConfig } from '@/hooks/useConfig';
import { cn } from '@/lib/utils';
import { Filter } from '@/modules/filter/Filter';
import {
  filterActiveClass,
  filterInputClass,
  filterItemClass,
} from '@/modules/filter/filterClassNames';
import { useFilterContext } from '@/modules/filter/FilterProvider';
import { useFilterQueryState } from '@/modules/filter/useFilterQueryState';
import { currentUserAtom } from '@/store/config.store';
import { LABELS, UsersSchema } from './reportFilter';

const ALL_USERS = 'Бүх ажилчид';

/** The till's cashiers, by name. */
const useUserOptions = () => {
  const { config } = useConfig();

  return config.users.map((user) => ({
    value: user.id,
    label: user.fullName || user.email || user.id,
  }));
};

/** The cashiers picked, the signed-in one until the URL says otherwise; none is every cashier. */
const useReportUsers = () => {
  const currentUser = useAtomValue(currentUserAtom);
  const [query, setQuery] = useFilterQueryState('users', UsersSchema);
  const selected = query ?? (currentUser ? [currentUser.id] : []);

  const toggle = (id: string) =>
    setQuery(selected.includes(id) ? selected.filter((one) => one !== id) : [...selected, id]);

  return { selected, toggle, selectAll: () => setQuery([]) };
};

/** Every cashier or some of them; `onPicked` runs after each pick. */
const UserOptionList = ({ onPicked }: { onPicked?: () => void }) => {
  const options = useUserOptions();
  const { selected, toggle, selectAll } = useReportUsers();
  const all = selected.length === 0;

  return (
    <Command>
      <div className="border-b bg-background">
        <CommandPrimitive.Input
          autoFocus
          placeholder={`${LABELS.users} хайх`}
          className={filterInputClass}
        />
      </div>
      <CommandList className="m-1 max-h-72">
        <CommandEmpty className="py-8 text-center text-[13px] text-muted-foreground">
          Олдсонгүй
        </CommandEmpty>
        <CommandItem
          value={ALL_USERS}
          className={cn(filterItemClass, all && filterActiveClass)}
          onSelect={() => {
            selectAll();
            onPicked?.();
          }}
        >
          <UsersIcon />
          <span className="truncate">{ALL_USERS}</span>
          {all && <CheckIcon className="ml-auto text-primary" />}
        </CommandItem>
        {options.map((option) => {
          const checked = selected.includes(option.value);

          return (
            <CommandItem
              key={option.value}
              value={`${option.label} ${option.value}`}
              className={cn(filterItemClass, checked && filterActiveClass)}
              onSelect={() => {
                toggle(option.value);
                onPicked?.();
              }}
            >
              <span className="truncate">{option.label}</span>
              {checked && <CheckIcon className="ml-auto text-primary" />}
            </CommandItem>
          );
        })}
      </CommandList>
    </Command>
  );
};

/** The cashiers' view in the filter popover. */
export const ReportUsersFilterView = () => {
  const { resetFilterState } = useFilterContext();

  return (
    <Filter.View filterKey="users">
      <UserOptionList onPicked={resetFilterState} />
    </Filter.View>
  );
};

/** The cashiers picked, in the bar; a click opens the list, which stays open for more picks. */
export const ReportUsersFilterBar = () => {
  const options = useUserOptions();
  const { selected } = useReportUsers();
  const names = options.filter((option) => selected.includes(option.value));

  const label =
    selected.length === 0
      ? ALL_USERS
      : selected.length > 1
        ? `${selected.length} ажилтан`
        : (names[0]?.label ?? selected[0]);

  return (
    <Filter.BarItem queryKey="users">
      <Filter.BarName>
        <UsersIcon />
        {LABELS.users}
      </Filter.BarName>
      <Popover>
        <PopoverTrigger asChild>
          <Filter.BarButton>
            <span className="truncate">{label}</span>
          </Filter.BarButton>
        </PopoverTrigger>
        <Filter.Content>
          <UserOptionList />
        </Filter.Content>
      </Popover>
    </Filter.BarItem>
  );
};
