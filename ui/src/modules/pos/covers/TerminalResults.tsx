import { Button, Collapsible, Textarea } from 'erxes-ui';
import { useTranslation } from 'react-i18next';
import { useDates } from '~/lib/format.ts';
import type { PosCover } from '~/lib/types.ts';

type Result = PosCover['details'][number]['terminalResults'][number];

/** What the terminal answered, laid out when it is JSON; as it came otherwise. */
const readable = (response: string) => {
  try {
    return JSON.stringify(JSON.parse(response), null, 2);
  } catch {
    return response;
  }
};

/**
 * A bank's card terminal settlements on a cash-up, folded under their count: when each was asked
 * and what the terminal answered, kept as it came. One the terminal never answered says so.
 */
export const TerminalResults = ({ title, results }: { title: string; results: Result[] }) => {
  const { t } = useTranslation('sales');
  const dates = useDates();

  return (
    <Collapsible>
      <Collapsible.Trigger render={<Button variant="ghost" size="sm" className="justify-start" />}>
        <Collapsible.TriggerIcon />
        {t('terminal-results-of', '{{title}}: {{count}} terminal settlements', {
          defaultValue_one: '{{title}}: {{count}} terminal settlement',
          title,
          count: results.length,
        })}
      </Collapsible.Trigger>
      <Collapsible.Panel>
        <ol className="flex flex-col gap-3 pt-2">
          {results.map((result, index) => {
            const label = t('terminal-answer', '{{title}} settlement {{number}}', {
              title,
              number: index + 1,
            });

            return (
              <li key={result.id} className="flex flex-col gap-1">
                <span className="text-xs text-muted-foreground">
                  {dates.dateTime(result.createdAt)}
                </span>
                {result.response === undefined ? (
                  <p className="text-sm text-destructive-text">
                    {t('terminal-pending', 'The terminal has not answered')}
                  </p>
                ) : (
                  <Textarea
                    aria-label={label}
                    readOnly
                    rows={8}
                    value={readable(result.response)}
                  />
                )}
              </li>
            );
          })}
        </ol>
      </Collapsible.Panel>
    </Collapsible>
  );
};
