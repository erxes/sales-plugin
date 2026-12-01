import { orpc as core } from '@erxes/core-contract/client';
import { useQuery } from '@tanstack/react-query';
import { MultiPicker } from './Picker.tsx';

// Core's tags and the views its team shares, of customers, companies and products: what
// pricing plans and product places pick records by besides the records themselves.

const STALE = 5 * 60_000;

type ListOf = 'customer' | 'company' | 'product';

/** Core's tags of customers, companies or products. */
export const useTags = (type: ListOf) =>
  useQuery({ ...core.tags.list.queryOptions({ input: { type } }), staleTime: STALE });

/** Core's views of customers, companies or products: the member's own and the shared ones. */
export const useViews = (recordType: ListOf) =>
  useQuery({ ...core.views.list.queryOptions({ input: { recordType } }), staleTime: STALE });

type ManyProps = {
  value: string[];
  onChange: (ids: string[]) => void;
  label: string;
  empty: string;
};

/** Core's tags of customers, companies or products. */
export const TagsPicker = ({
  type,
  value,
  onChange,
  label,
  empty,
}: ManyProps & { type: ListOf }) => {
  const tags = useTags(type);

  return (
    <MultiPicker
      variant="outline"
      className="w-full"
      label={label}
      placeholder={empty}
      values={value}
      onChange={onChange}
      loading={tags.isPending}
      options={(tags.data?.data ?? []).map((tag) => ({ value: tag.id, label: tag.name }))}
    />
  );
};

/** Core's shared views of customers, companies or products: the old segments. */
export const ViewsPicker = ({
  recordType,
  value,
  onChange,
  label,
  empty,
}: ManyProps & { recordType: ListOf }) => {
  const views = useViews(recordType);

  // The plugin reads a view as the organisation, so only shared ones hold.
  const shared = (views.data?.data ?? []).filter((view) => view.shared || value.includes(view.id));

  return (
    <MultiPicker
      variant="outline"
      className="w-full"
      label={label}
      placeholder={empty}
      values={value}
      onChange={onChange}
      loading={views.isPending}
      options={shared.map((view) => ({ value: view.id, label: view.name }))}
    />
  );
};
