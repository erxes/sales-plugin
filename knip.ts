import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    '.': {
      entry: ['{tools,migration,scripts}/*.ts', 'e2e/*.{spec,setup}.ts'],
      project: ['*.ts', '{tools,migration,scripts,e2e}/**/*.ts'],
      // The check task runs these: oxlint calls tsrs-lint through OXLINT_TSGOLINT_PATH, and
      // react-doctor reads doctor.config.jsonc.
      ignoreDependencies: ['tsrs', 'react-doctor'],
    },
    api: {
      // drizzle-kit reads every file in the schema folder (drizzle.config.ts).
      entry: ['src/db/schema/*.ts'],
      project: ['src/**/*.ts'],
    },
    ui: {
      entry: ['src/config.tsx', 'src/Sales.tsx'],
      project: ['src/**/*.{ts,tsx,css}'],
    },
  },
};

export default config;
