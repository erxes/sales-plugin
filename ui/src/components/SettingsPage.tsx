import type { Icon } from '@tabler/icons-react';
import { IconDeviceFloppy } from '@tabler/icons-react';
import { Button, Form, PageContainer, ScrollArea, Spinner } from 'erxes-ui';
import { type ReactNode, useId } from 'react';
import type { FieldValues, UseFormReturn } from 'react-hook-form';
import { useTranslation } from 'react-i18next';
import { ErrorState, Loading } from './States.tsx';
import { SettingsHeader } from './SettingsTable.tsx';

/**
 * A settings page as core's Settings › Profile draws one: the header with the
 * breadcrumb, then one centred column of cards that scrolls under it.
 */
export const SettingsPage = ({
  title,
  icon,
  parent,
  query,
  children,
}: {
  title: string;
  icon?: Icon;
  /** A level between Settings and the page, such as eBarimt. */
  parent?: { label: string; to?: string; icon?: Icon };
  /** What the page shows: its spinner, or its error and a retry, until it has loaded. */
  query?: { isPending: boolean; error: Error | null; refetch: () => unknown };
  children: ReactNode;
}) => (
  <PageContainer>
    <SettingsHeader title={title} icon={icon} parent={parent} />
    <ScrollArea className="min-h-0 flex-1">
      <div className="mx-auto flex w-full max-w-3xl flex-col gap-4 p-6">
        {query?.isPending && <Loading />}
        {query?.error && <ErrorState error={query.error} retry={() => void query.refetch()} />}
        {!query?.isPending && !query?.error && children}
      </div>
    </ScrollArea>
  </PageContainer>
);

/** A card on a settings page: its title, a line on what it is for, then its fields. */
export const SettingsSection = ({
  title,
  description,
  action,
  children,
}: {
  title: string;
  description?: string;
  /** A control at the title's end, such as "Add rule". */
  action?: ReactNode;
  children: ReactNode;
}) => {
  const id = useId();

  return (
    <section aria-labelledby={id} className="space-y-4 rounded-lg border bg-background p-5">
      <div className="flex items-start gap-2">
        <div className="flex-1">
          <h2 id={id} className="text-base font-semibold">
            {title}
          </h2>
          {description && <p className="text-sm text-muted-foreground">{description}</p>}
        </div>
        {action}
      </div>
      {children}
    </section>
  );
};

/**
 * The page's one form: its cards, then the sticky bar with Discard (off until
 * something changed) and Save. A member who may not change sees the fields
 * disabled and no bar.
 */
export const SettingsForm = <T extends FieldValues>({
  form,
  onSave,
  saving,
  canChange = true,
  isNew = false,
  children,
}: {
  form: UseFormReturn<T>;
  /** Called with the checked values; errors show under their fields instead. */
  onSave: (values: T) => void;
  saving: boolean;
  canChange?: boolean;
  /** A form for something not saved yet saves without a change. */
  isNew?: boolean;
  children: ReactNode;
}) => {
  const { t } = useTranslation('sales');
  const dirty = form.formState.isDirty;

  return (
    <Form {...form}>
      <form
        noValidate
        className="flex flex-col gap-4"
        onSubmit={(event) => void form.handleSubmit(onSave)(event)}
      >
        <fieldset disabled={!canChange} className="flex min-w-0 flex-col gap-4">
          {children}
        </fieldset>
        {canChange && (
          <div className="sticky bottom-0 flex justify-end gap-2 border-t bg-background/95 py-3 backdrop-blur">
            <Button type="button" variant="ghost" disabled={!dirty} onClick={() => form.reset()}>
              {t('discard', 'Discard')}
            </Button>
            <Button type="submit" disabled={saving || !(dirty || isNew)}>
              {saving ? <Spinner size="sm" /> : <IconDeviceFloppy />}
              {t('save', 'Save')}
            </Button>
          </div>
        )}
      </form>
    </Form>
  );
};
