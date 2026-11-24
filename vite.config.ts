import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { preset } from '@erxes/lint';
import { configDefaults, defineConfig } from 'vite-plus';
import { noSkips } from './tools/test/no-skips.ts';

// The type check is tsrs (TypeScript 7) running as oxlint's tsgolint.
const tsrs = 'OXLINT_TSGOLINT_PATH=node_modules/.bin/tsrs-lint';

// React Doctor on ui/ (doctor.config.jsonc), failing on any warning. Offline: no score upload,
// share link or crash reports, and no dependency scan.
const reactDoctor = 'react-doctor --no-score --no-supply-chain --blocking warning';

// Vite Task tracks the files each command reads; the lockfile is listed too, so an
// install that changes a dependency always reruns the task.
const tracked = { input: [{ auto: true }, 'pnpm-lock.yaml'] };

// The POS hub's server is a plugin's api/ again, run in the shop: every preset rule for a path in
// api/ holds for the same path in pos/server.
const presetOverrides = preset.overrides.map((override) => ({
  ...override,
  files: override.files.flatMap((glob) =>
    glob.startsWith('api/') ? [glob, `pos/server/${glob.slice('api/'.length)}`] : [glob],
  ),
}));

// The till (pos/ui) is its own app with the old POS client's look, not a remote web loads, so the
// rules that keep a plugin page on erxes-ui and web's styles (shadcn/*, erxes/*, the restricted
// imports and globals) are not its rules. Every React rule of ui/ holds for it.
const uiOverride = preset.overrides.find((override) => override.files.includes('ui/**'));

const tillOverride = uiOverride && {
  ...uiOverride,
  files: ['pos/ui/**'],
  rules: Object.fromEntries(
    Object.entries(uiOverride.rules ?? {}).filter(
      ([rule]) => rule.startsWith('react/') || rule === 'import/no-unassigned-import',
    ),
  ),
};

const tillConfigs = {
  // The bundler reads its config's default export and the dev server's ports from the shell.
  files: ['pos/ui/rsbuild.config.ts'],
  rules: { 'node/no-process-env': 'off' as const, 'import/no-default-export': 'off' as const },
};

export default defineConfig({
  run: {
    tasks: {
      // A rerun with no edits replays the last result.
      check: {
        command: `erxes-check-escapes && ${tsrs} vp check && ${reactDoctor} && knip && erxes-check-docs && pnpm check:generated`,
        cache: tracked,
      },
      fix: { command: `${tsrs} vp check --fix`, cache: false },
      test: { command: 'vp test run', cache: { ...tracked, env: ['DATA_TEST_URL'] } },
    },
  },
  fmt: {
    singleQuote: true,
    sortPackageJson: true,
    ignorePatterns: [
      '**/node_modules/**',
      '**/dist/**',
      'coverage/**',
      'e2e/test-results/**',
      'api/drizzle/**',
      'pos/server/drizzle/**',
      'pnpm-lock.yaml',
    ],
  },
  // The rules core and every plugin share, with the overrides for a plugin's api/, ui/ and
  // migration kit. Change them in core's packages/lint; a new @erxes/lint brings them here.
  lint: {
    ...preset,
    ignorePatterns: ['**/node_modules/**', '**/dist/**', 'coverage/**', 'e2e/test-results/**'],
    overrides: [
      ...presetOverrides,
      ...(tillOverride ? [tillOverride, tillConfigs] : []),
      {
        // The browser flows read where the stack runs, and Playwright loads its config's default export.
        files: ['e2e/playwright.config.ts'],
        rules: { 'node/no-process-env': 'off', 'import/no-default-export': 'off' },
      },
    ],
  },
  test: {
    reporters: [...configDefaults.reporters, noSkips()],
    // A pull request runs only the test files its changes reach through imports (`--changed`,
    // plugin CI's integration job). A change to an input tests read without importing it reruns
    // every file: the toolchain and CI, the test setup, and the files code reads at run time
    // (migrations, SQL, JSON), which is anything in api/, ui/, pos/ that isn't TypeScript.
    forceRerunTriggers: [
      ...configDefaults.forceRerunTriggers,
      '**/.github/**',
      '**/pnpm-lock.yaml',
      '**/pnpm-workspace.yaml',
      '**/.node-version',
      '**/patches/**',
      '**/tsconfig*.json',
      '**/tools/test/**',
      '**/api/src/test/**',
      '**/{api,ui,pos}/**/!(*.ts|*.tsx)',
    ],
    projects: [
      {
        root: 'api',
        test: {
          name: 'api',
          include: ['src/**/*.test.ts'],
          environment: 'node',
          setupFiles: [resolve(import.meta.dirname, 'api/src/test/setup.ts')],
          // config.ts needs these; tests never reach core.
          env: {
            CORE_URL: 'http://127.0.0.1:9',
            PLUGIN_SECRET: 'test-secret-'.padEnd(32, 'x'),
            LOG_LEVEL: 'silent',
          },
        },
      },
      {
        root: 'pos/server',
        test: {
          name: 'pos-server',
          include: ['src/**/*.test.ts'],
          environment: 'node',
          // The files share the database file and the stand-in's port.
          fileParallelism: false,
          // Its own file each run: libSQL's in-memory database drops data between connections.
          env: {
            DATA_URL: `file:${join(tmpdir(), `sales-pos-test-${process.pid}.db`)}`,
            // The tests' stand-in for the sales API listens here (src/__tests__/salesApi.ts).
            SALES_URL: 'http://127.0.0.1:39417',
            LOG_LEVEL: 'silent',
          },
        },
      },
      {
        root: 'ui',
        resolve: {
          alias: {
            '@': resolve(import.meta.dirname, 'ui/src/modules'),
            '~': resolve(import.meta.dirname, 'ui/src'),
          },
        },
        test: {
          name: 'ui',
          include: ['src/**/*.test.ts', 'src/**/*.test.tsx'],
          environment: 'happy-dom',
          // erxes-ui's Editor imports its stylesheet, which only Vite can load.
          server: { deps: { inline: [/@erxes\/ui/] } },
        },
      },
    ],
  },
});
