# ui

The Module Federation remote `sales_ui`. web loads `./config` (`CONFIG`)
and renders `./sales` (the `Sales` export) under `/sales/*`.

- `rsbuild.config.ts` declares web's shared singletons with `import: false`,
  reading the list from `erxes-ui/federation`, so it follows the installed
  erxes-ui. A missing name bundles a second copy and breaks at runtime.
- A feature is a folder in `src/modules`, as in `api/src/modules`, with its
  settings pages in its own `settings` folder (`src/modules/pos/settings`).
  What features share sits in `src`: `src/components`, `src/lib`,
  `src/layout`, `src/orpc.ts`. A folder's own files import as `./`; anything
  else as `@/<feature>/…` (`src/modules`) or `~/…` (`src`), set in
  `tsconfig.json` and `rsbuild.config.ts`. Never `../`.
- Build pages from `erxes-ui` components and its root export only. The host
  provides React, the router, the query client and erxes-ui; web's CSS
  styles them, so use Tailwind classes web already uses.
- Data goes through `src/orpc.ts`: `useQuery(orpc.items.list.queryOptions(...))`,
  `useMutation(orpc.items.create.mutationOptions(...))`. Types come from
  `api/src/router.ts`; after a mutation, invalidate `orpc.<group>.key()`.
- Text uses `t(key, 'English default')` from `react-i18next`.
- The deals page opens on the board (`useDealDisplays`' first display) until the member picks
  another. A stage folds to a narrow strip from its column header; the folded stages are kept per
  pipeline in this browser (`DealsBoard`'s `foldedStages`).
- Development: `pnpm dev:ui` serves `http://localhost:3099/remoteEntry.js`;
  web loads it from the manifest's `UI_ENTRY_URL` or from its own
  `PUBLIC_PLUGINS=sales_ui@http://localhost:3099/remoteEntry.js`.
