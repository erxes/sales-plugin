import { CORE_API_PREFIX, type coreContract } from '@erxes/core-contract';
import { coreRoutes } from '@erxes/core-contract/routes';
import { createORPCClient } from '@orpc/client';
import type { ContractRouterClient } from '@orpc/contract';
import { OpenAPILink } from '@orpc/openapi-client/fetch';
import { createTanstackQueryUtils } from '@orpc/tanstack-query';

/**
 * Core's API, for what core owns: team members, customers, companies and
 * products. web serves this remote, so core is on the same origin and the
 * member's own session goes with each call: they see what their core role
 * lets them see. The plugin's own API goes through `orpc.ts`.
 */
const client: ContractRouterClient<typeof coreContract> = createORPCClient(
  new OpenAPILink(coreRoutes, {
    url: () => `${window.location.origin}${CORE_API_PREFIX}`,
    fetch: (request, init) => globalThis.fetch(request, { ...init, credentials: 'same-origin' }),
  }),
);

/** `useQuery(core.users.list.queryOptions({ input }))`. */
export const core = createTanstackQueryUtils(client, { path: ['core'] });
