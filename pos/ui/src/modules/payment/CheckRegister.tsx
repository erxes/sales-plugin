import { ORPCError } from '@orpc/client';
import { useQuery } from '@tanstack/react-query';
import { CornerDownLeftIcon } from 'lucide-react';
import { useState } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { orpc } from '@/lib/orpc';

/** The registration number the cashier checked, and the company the tax office knows by it. */
export const useCompanyCheck = (initial: string | null) => {
  const [asked, setAsked] = useState(initial);

  const { data, error, isFetching } = useQuery({
    ...orpc.buyers.findCompany.queryOptions({ input: { no: asked ?? '' } }),
    enabled: Boolean(asked),
    retry: false,
  });

  return {
    asked,
    ask: setAsked,
    isFetching,
    error,
    /** The company the receipt is made out to, once the tax office knows its number. */
    company: asked && data && !isFetching ? { registerNumber: asked, name: data.name } : null,
  };
};

type Check = ReturnType<typeof useCompanyCheck>;

/** The company's name in green, or in red that the tax office has none by that number. */
const Answer = ({ check: { asked, isFetching, error, company } }: { check: Check }) => {
  if (!asked || isFetching) return null;

  if (company)
    return (
      <p className="mt-[6px] font-bold text-green-500">{company.name ?? company.registerNumber}</p>
    );

  return error ? (
    <p className="mt-[6px] font-bold text-red-500">
      {error instanceof ORPCError && error.code === 'BAD_REQUEST'
        ? 'Байгууллага олдсонгүй'
        : error.message}
    </p>
  ) : null;
};

/** The company's registration number, checked at the tax office when the cashier presses Enter. */
export const CheckRegister = ({ check }: { check: Check }) => {
  const [current, setCurrent] = useState(check.asked ?? '');

  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        check.ask(current.trim());
      }}
    >
      <Label className="block pb-2" htmlFor="registerNumber">
        Байгууллагын РД
      </Label>
      <div className="relative">
        <Input
          // The old till put the cashier straight in the field.
          autoFocus
          className="pl-4 pr-8"
          id="registerNumber"
          placeholder="Байгууллагын РД"
          disabled={check.isFetching}
          value={current}
          onChange={(event) => setCurrent(event.target.value)}
        />
        <Button
          className="absolute right-0 top-0 bg-white"
          type="submit"
          variant="outline"
          loading={check.isFetching}
          disabled={current.trim().length < 7}
        >
          {!check.isFetching && <CornerDownLeftIcon className="-ml-1 mr-2 h-4 w-4" />}
          Enter
        </Button>
      </div>
      <Answer check={check} />
    </form>
  );
};
