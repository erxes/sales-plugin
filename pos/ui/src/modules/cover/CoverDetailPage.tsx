import { useQuery } from '@tanstack/react-query';
import { useNavigate, useSearchParams } from 'react-router';
import { Loader } from '@/components/ui/loader';
import { ScrollArea } from '@/components/ui/scroll-area';
import { orpc } from '@/lib/orpc';
import { CoverDates } from './CoverDates';
import { CoverForm, useFetchAmounts } from './CoverForm';
import { CoverLayout } from './CoverLayout';

/**
 * A new cash-up: only its end to pick. Fetching the amounts makes it on the hub, as the old
 * client made its draft, and opens it to be counted.
 */
const NewCover = () => {
  const navigate = useNavigate();

  const amounts = useFetchAmounts(
    undefined,
    (cover) => void navigate(`/cover/detail?id=${cover.id}`, { replace: true }),
  );

  return (
    <div className="flex-auto overflow-hidden">
      <ScrollArea className="h-full max-h-full px-5 py-4">
        <CoverDates
          beginAt={null}
          endAt={null}
          disabled={false}
          loading={amounts.isPending}
          onFetch={amounts.mutate}
        />
      </ScrollArea>
    </div>
  );
};

/** The cash-up `?id=` names to count, or a new one without it. */
const CoverDetail = ({ id }: { id: string | null }) => {
  const { data: cover, error } = useQuery({
    ...orpc.covers.detail.queryOptions({ input: { id: id ?? '' } }),
    enabled: Boolean(id),
  });

  if (!id) return <NewCover />;

  if (error)
    return (
      <div role="alert" className="space-y-3 p-5">
        <p>{error.message}</p>
      </div>
    );

  return cover ? <CoverForm key={cover.id} cover={cover} /> : <Loader />;
};

export const CoverDetailPage = () => {
  const [params] = useSearchParams();

  return (
    <CoverLayout>
      <CoverDetail id={params.get('id')} />
    </CoverLayout>
  );
};
