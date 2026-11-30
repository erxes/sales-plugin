import { ORPCError } from '@orpc/client';
import { IconCircleCheck, IconCircleX, IconSearch } from '@tabler/icons-react';
import { useQuery } from '@tanstack/react-query';
import { Button, cn, Input, Label, Spinner } from 'erxes-ui';
import { useState } from 'react';
import { orpc } from '@/lib/orpc';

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
    company: asked && data && !isFetching ? { registerNumber: asked, name: data.name } : null,
  };
};

export type CompanyCheck = ReturnType<typeof useCompanyCheck>;

const Answer = ({ check: { asked, isFetching, error, company } }: { check: CompanyCheck }) => {
  if (!asked || isFetching || (!company && !error)) return null;

  const notFound = error instanceof ORPCError && error.code === 'BAD_REQUEST';

  return (
    <div
      role="status"
      className={cn(
        'flex items-center gap-2 rounded-md px-3 py-2 text-sm font-semibold',
        company ? 'bg-success/10 text-success-text' : 'bg-destructive/10 text-destructive-text',
      )}
    >
      {company ? (
        <IconCircleCheck className="size-4 flex-none" />
      ) : (
        <IconCircleX className="size-4 flex-none" />
      )}
      <span className="truncate">
        {company
          ? (company.name ?? company.registerNumber)
          : notFound
            ? 'Байгууллага олдсонгүй'
            : error?.message}
      </span>
    </div>
  );
};

export const CheckRegister = ({ check }: { check: CompanyCheck }) => {
  const [current, setCurrent] = useState(check.asked ?? '');

  return (
    <form
      className="flex flex-col gap-1.5"
      onSubmit={(event) => {
        event.preventDefault();
        check.ask(current.trim());
      }}
    >
      <Label variant="muted" htmlFor="registerNumber">
        Байгууллагын регистрийн дугаар
      </Label>
      <div className="flex gap-2">
        <Input
          autoFocus
          variant="bordered"
          className="h-9 flex-auto"
          id="registerNumber"
          placeholder="Жишээ: 1234567"
          disabled={check.isFetching}
          inputMode="numeric"
          value={current}
          onChange={(event) => setCurrent(event.target.value.replace(/\D/g, '').slice(0, 12))}
        />
        <Button
          className="h-9 flex-none"
          type="submit"
          variant="outline"
          disabled={check.isFetching || current.trim().length < 7}
        >
          {check.isFetching ? <Spinner size="sm" /> : <IconSearch />}
          Шалгах
        </Button>
      </div>
      <Answer check={check} />
    </form>
  );
};
