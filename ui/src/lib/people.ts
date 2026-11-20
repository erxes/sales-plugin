import { keepPreviousData, useQuery } from '@tanstack/react-query';
import { orpc as core } from '@erxes/core-contract/client';

const STALE = 5 * 60_000;

const idsOf = (ids: (string | null | undefined)[]) =>
  [...new Set(ids.filter((id): id is string => Boolean(id)))].toSorted();

const byId = <T extends { id: string }>(rows: T[] | undefined) =>
  new Map((rows ?? []).map((row) => [row.id, row]));

type Named = {
  fullName?: string | null;
  firstName?: string | null;
  lastName?: string | null;
  primaryName?: string | null;
  primaryEmail?: string | null;
  email?: string | null;
};

/** What a member, customer or company is called. */
export const nameOf = (record: Named | undefined) =>
  record?.primaryName?.trim() ||
  record?.fullName?.trim() ||
  [record?.firstName, record?.lastName].filter(Boolean).join(' ').trim() ||
  record?.primaryEmail ||
  record?.email ||
  '';

/** Team members with these ids, by id. */
export const useMembers = (ids: (string | null | undefined)[]) => {
  const wanted = idsOf(ids);

  const { data } = useQuery({
    ...core.users.list.queryOptions({ input: { ids: wanted.join(','), limit: 100 } }),
    enabled: wanted.length > 0,
    staleTime: STALE,
  });

  return byId(data?.data);
};

/** The signed-in member's id: web's session query, so it costs no request. */
export const useMeId = () =>
  useQuery({ ...core.auth.me.queryOptions(), staleTime: 60_000, retry: false }).data?.user.id;

/** The members with `meId` moved to the top: most picks are your own. */
export const meFirst = <T extends { id: string }>(items: T[], meId: string | null | undefined) => {
  const me = items.find((item) => item.id === meId);

  return me ? [me, ...items.filter((item) => item !== me)] : items;
};

/** Active team members matching `search`, for pickers. */
export const useMemberSearch = (search: string) =>
  useQuery({
    ...core.users.list.queryOptions({
      input: { isActive: true, limit: 30, ...(search ? { search } : {}) },
    }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

export const useCustomers = (ids: (string | null | undefined)[]) => {
  const wanted = idsOf(ids);

  const { data } = useQuery({
    ...core.customers.list.queryOptions({ input: { ids: wanted.join(','), limit: 100 } }),
    enabled: wanted.length > 0,
    staleTime: STALE,
  });

  return byId(data?.data);
};

export const useCustomerSearch = (search: string) =>
  useQuery({
    ...core.customers.list.queryOptions({ input: { limit: 30, ...(search ? { search } : {}) } }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

export const useCompanies = (ids: (string | null | undefined)[]) => {
  const wanted = idsOf(ids);

  const { data } = useQuery({
    ...core.companies.list.queryOptions({ input: { ids: wanted.join(','), limit: 100 } }),
    enabled: wanted.length > 0,
    staleTime: STALE,
  });

  return byId(data?.data);
};

export const useCompanySearch = (search: string) =>
  useQuery({
    ...core.companies.list.queryOptions({ input: { limit: 30, ...(search ? { search } : {}) } }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

/** Active products of the shared catalog matching `search`. */
export const useProductSearch = (search: string) =>
  useQuery({
    ...core.products.list.queryOptions({
      input: { all: true, limit: 30, ...(search ? { search } : {}) },
    }),
    staleTime: 60_000,
    placeholderData: keepPreviousData,
  });

/** Products with these ids, archived ones too, by id. */
export const useProducts = (ids: (string | null | undefined)[]) => {
  const wanted = idsOf(ids);

  const { data } = useQuery({
    ...core.products.lookup.queryOptions({ input: { ids: wanted.join(',') } }),
    enabled: wanted.length > 0,
    staleTime: STALE,
  });

  return byId(data?.data);
};

/** Every product category. */
export const useProductCategories = () =>
  useQuery({ ...core.productCategories.list.queryOptions(), staleTime: STALE });

/** The organisation's currency, which POS amounts are in. */
export const useOrgCurrency = () => {
  const { data } = useQuery({ ...core.organizations.current.queryOptions(), staleTime: STALE });

  return data?.currency;
};
