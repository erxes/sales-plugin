import { useQuery } from '@tanstack/react-query';
import { z } from 'zod';
import { useConfig } from '@/hooks/useConfig';
import { useLiveOrders } from '@/hooks/useLiveOrders';
import { orpc } from '@/lib/orpc';

const WaitingScreen = z.object({ contentUrl: z.string().optional() });

const Numbers = ({
  title,
  numbers,
  ready,
}: {
  title: string;
  numbers: string[];
  ready?: boolean;
}) => (
  <div className="flex flex-col p-6">
    <h2
      className={
        ready
          ? 'mb-6 text-4xl font-black text-green-500'
          : 'mb-6 text-4xl font-black text-amber-500'
      }
    >
      {title}
    </h2>
    <div className="grid grid-cols-3 gap-4">
      {numbers.map((number) => (
        <div
          key={number}
          className={
            ready
              ? 'rounded-xl bg-green-500 py-6 text-center text-5xl font-black text-white'
              : 'rounded-xl bg-amber-400 py-6 text-center text-5xl font-black text-black'
          }
        >
          {number}
        </div>
      ))}
    </div>
  </div>
);

/** The orders' day counts, as the screen shows them. */
const numbers = (rows: { number: string }[] | undefined) =>
  (rows ?? []).map((order) => order.number.split('_')[1] ?? order.number);

/** The pick-up screen: numbers being made, and numbers ready, live. */
export const WaitingPage = () => {
  useLiveOrders();

  const { config } = useConfig();
  const { contentUrl } = WaitingScreen.safeParse(config.pos.waitingScreen).data ?? {};

  const { data: making } = useQuery(
    orpc.orders.list.queryOptions({
      input: { statuses: ['new', 'doing', 'reDoing'], perPage: 30 },
    }),
  );

  const { data: ready } = useQuery(
    orpc.orders.list.queryOptions({ input: { statuses: ['done'], perPage: 30 } }),
  );

  return (
    <div className="grid h-screen grid-cols-2 divide-x">
      <Numbers title="Бэлтгэж байна" numbers={numbers(making?.orders)} />
      <div className="flex flex-col">
        <Numbers title="Бэлэн боллоо" numbers={numbers(ready?.orders)} ready />
        {contentUrl && (
          <iframe
            title="content"
            src={contentUrl}
            sandbox="allow-scripts"
            className="mt-auto h-1/2 w-full border-0"
          />
        )}
      </div>
    </div>
  );
};
