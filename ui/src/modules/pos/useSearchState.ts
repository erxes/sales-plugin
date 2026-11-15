import { useSearchParams } from 'react-router-dom';

/**
 * The address's search params, and `set` that changes several at once: an
 * empty value removes its key. Changing `opens` (a sheet) adds a history entry,
 * so Back closes it; filters replace the entry.
 */
export const useSearchState = (opens: string) => {
  const [params, setParams] = useSearchParams();

  const set = (changes: Record<string, string | string[] | null>) =>
    setParams(
      (current) => {
        const next = new URLSearchParams(current);

        for (const [key, value] of Object.entries(changes)) {
          const text = Array.isArray(value) ? value.join(',') : value;

          if (text) next.set(key, text);
          else next.delete(key);
        }

        return next;
      },
      { replace: !(opens in changes) },
    );

  return { params, set };
};
