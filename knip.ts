import type { KnipConfig } from 'knip';

const config: KnipConfig = {
  workspaces: {
    '.': {
      entry: ['{tools,migration,scripts}/*.ts', 'e2e/*.{spec,setup}.ts'],
      project: ['*.ts', '{tools,migration,scripts,e2e}/**/*.ts'],
      // Oxlint runs tsrs-lint through OXLINT_TSGOLINT_PATH in the check task.
      ignoreDependencies: ['tsrs'],
    },
    api: {
      project: ['src/**/*.ts'],
    },
    ui: {
      entry: ['src/config.tsx', 'src/Sales.tsx'],
      project: ['src/**/*.{ts,tsx,css}'],
    },
  },
};

export default config;
