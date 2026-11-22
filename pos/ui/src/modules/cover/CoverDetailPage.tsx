import { useQuery } from '@tanstack/react-query';
import { useSearchParams } from 'react-router';
import { Loader } from '@/components/ui/loader';
import { orpc } from '@/lib/orpc';
import { CoverForm } from './CoverForm';
import { CoverLayout } from './CoverLayout';

/** The cash-up `?id=` names to change, or a new one without it. */
const CoverDetail = ({ id }: { id: string | null }) => {
  const { data: cover, error } = useQuery({
    ...orpc.covers.detail.queryOptions({ input: { id: id ?? '' } }),
    enabled: Boolean(id),
  });

  if (!id) return <CoverForm />;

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
