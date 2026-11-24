import type { Icon } from '@tabler/icons-react';
import { IconArrowRight } from '@tabler/icons-react';
import { Button, ScrollArea, Tabs } from 'erxes-ui';
import { parseAsStringLiteral, useQueryState } from 'nuqs';
import { type ReactNode, useRef } from 'react';
import { type FieldErrors, type FieldValues, type FormState, useFormState } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { SettingsForm, type SettingsFormProps } from './SettingsPage.tsx';

/** One tab of a settings page: its row in the page's sidebar, and the cards it shows. */
export type SettingsTab<V extends string> = {
  value: V;
  label: string;
  icon: Icon;
  content: ReactNode;
};

/** What a tab's row shows beside its name: one of its fields breaks a rule, or has an unsaved change. */
type Mark = 'failing' | 'changed';

/** A dot at the icon's corner while the sidebar shows icons only, after the name beside it. */
const DOTS: Record<Mark, string> = {
  failing: 'absolute top-1 right-1 size-1.5 rounded-full bg-destructive lg:static lg:ml-auto',
  changed: 'absolute top-1 right-1 size-1.5 rounded-full bg-primary lg:static lg:ml-auto',
};

/** Whether react-hook-form's flag for a field, or for any of its items or keys, is set. */
const flagged = (flag: unknown): boolean =>
  flag === true || (typeof flag === 'object' && flag !== null && Object.values(flag).some(flagged));

const TabRow = <V extends string>({ tab, mark }: { tab: SettingsTab<V>; mark?: Mark }) => {
  const { t } = useTranslation('sales');

  return (
    <Tabs.Trigger value={tab.value} title={tab.label} className="relative">
      <tab.icon aria-hidden="true" />
      <span className="sr-only lg:not-sr-only lg:min-w-0 lg:truncate">{tab.label}</span>
      {mark && (
        <span className={DOTS[mark]}>
          <span className="sr-only">
            {mark === 'failing' ? t('tab-failing', 'Needs a fix') : t('tab-changed', 'Not saved')}
          </span>
        </span>
      )}
    </Tabs.Trigger>
  );
};

/**
 * The tabs holding broken rules and unsaved changes, by where `fieldTabs` puts each field. It
 * takes the form's state whole, as erxes-ui's `getFieldState` does: react-hook-form changes the
 * dirty fields in place, so a memoized read of them alone (the React Compiler's) would go stale.
 */
const marksOf = <T extends FieldValues, V extends string>(
  state: FormState<T>,
  fieldTabs: Record<Extract<keyof T, string>, V>,
) => {
  const where = new Map<string, V>(Object.entries(fieldTabs));
  const tabsOf = (fields: string[]) => new Set(fields.map((field) => where.get(field)));
  const failing = tabsOf(Object.keys(state.errors));

  const changed = tabsOf(
    Object.entries(state.dirtyFields)
      .filter(([, flag]) => flagged(flag))
      .map(([field]) => field),
  );

  return {
    /** The tabs of the fields that broke a rule. */
    failingIn: (broken: FieldErrors<T>) => tabsOf(Object.keys(broken)),
    markOf: (tab: V): Mark | undefined => {
      if (failing.has(tab)) return 'failing';

      return changed.has(tab) ? 'changed' : undefined;
    },
  };
};

/** Each tab's cards, kept mounted while hidden so the form keeps every field. */
const Panels = <V extends string>({ tabs }: { tabs: readonly SettingsTab<V>[] }) =>
  tabs.map((each) => (
    <Tabs.Content key={each.value} value={each.value} keepMounted>
      <div className="flex flex-col gap-4">{each.content}</div>
    </Tabs.Content>
  ));

/** The sidebar: the form's tabs, then the tabs that act at once, apart under a rule. */
const TabRail = <V extends string, A extends string>({
  label,
  tabs,
  actions,
  markOf,
}: {
  label: string;
  tabs: readonly SettingsTab<V>[];
  actions: readonly SettingsTab<A>[];
  markOf: (tab: V) => Mark | undefined;
}) => (
  <div className="flex w-14 flex-none flex-col overflow-y-auto border-r bg-sidebar p-2 lg:w-56 lg:p-3">
    <Tabs.List variant="vertical" aria-label={label}>
      {tabs.map((each) => (
        <TabRow key={each.value} tab={each} mark={markOf(each.value)} />
      ))}
      {actions.length > 0 && (
        <div className="mt-2 flex flex-col gap-1 border-t pt-2">
          {actions.map((each) => (
            <TabRow key={each.value} tab={each} />
          ))}
        </div>
      )}
    </Tabs.List>
  </div>
);

/** A new record's way through its tabs, at the start of the form's bar. */
const NextTab = ({ label, onOpen }: { label: string; onOpen: () => void }) => {
  const { t } = useTranslation('sales');

  return (
    <Button type="button" variant="secondary" className="mr-auto" onClick={onOpen}>
      {t('next-tab', 'Next: {{tab}}', { tab: label })}
      <IconArrowRight />
    </Button>
  );
};

/**
 * A settings page in tabs, laid out as core lays out an expanded record: the tabs down a
 * sidebar, one tab's cards beside them, so a long page reads a part at a time. `tabs` hold
 * the fields of the page's one form and its bar saves them together; a tab's row is marked
 * while one of its fields (`fieldTabs`) breaks a rule or has an unsaved change, and Save
 * opens the first tab with a broken rule. `actions` act at once (a token, a trial), so they
 * sit apart, outside the form and its bar. A new record's bar steps through the tabs. The
 * open tab is in the address (`?section=`), so a reload or a link keeps it.
 */
export const SettingsTabs = <T extends FieldValues, V extends string, A extends string = never>({
  label,
  tabs,
  fieldTabs,
  actions = [],
  ...formProps
}: SettingsFormProps<T> & {
  /** What the tabs are of, for screen readers: the record's name. */
  label: string;
  tabs: readonly [SettingsTab<V>, ...SettingsTab<V>[]];
  /** The tab each field of the form is on. */
  fieldTabs: Record<Extract<keyof T, string>, V>;
  actions?: readonly SettingsTab<A>[];
}) => {
  const top = useRef<HTMLDivElement>(null);
  const values = [...tabs, ...actions].map((each) => each.value);

  const [tab, setTab] = useQueryState(
    'section',
    parseAsStringLiteral(values).withDefault(tabs[0].value),
  );

  const formState = useFormState({ control: formProps.form.control });
  const { failingIn, markOf } = marksOf(formState, fieldTabs);
  const index = tabs.findIndex((each) => each.value === tab);
  const next = formProps.isNew && index >= 0 ? tabs[index + 1] : undefined;

  const open = (value: V | A) => {
    void setTab(value);
    top.current?.scrollIntoView({ block: 'start' });
  };

  const openFailing = (broken: FieldErrors<T>) => {
    const failing = failingIn(broken);
    const first = tabs.find((each) => failing.has(each.value));

    if (first) open(first.value);
  };

  return (
    <Tabs value={tab} onValueChange={open} orientation="vertical" className="flex min-h-0 flex-1">
      <TabRail label={label} tabs={tabs} actions={actions} markOf={markOf} />
      <ScrollArea className="min-h-0 flex-1">
        <div ref={top} className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
          <div hidden={index < 0}>
            <SettingsForm
              {...formProps}
              onInvalid={openFailing}
              start={next && <NextTab label={next.label} onOpen={() => open(next.value)} />}
            >
              <Panels tabs={tabs} />
            </SettingsForm>
          </div>
          <Panels tabs={actions} />
        </div>
      </ScrollArea>
    </Tabs>
  );
};
