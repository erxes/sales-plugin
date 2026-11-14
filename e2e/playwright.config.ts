import { defineConfig, devices } from '@playwright/test';
import { OWNER_STATE } from './fixtures.ts';

// The stack under test: deploy/docker-compose.yml, as CI starts it.
const { CI, E2E_BASE_URL } = process.env;

/**
 * Daily flows in Chromium against core's web with sales installed, on a fresh
 * database. The setup project creates the organisation through core's API; every
 * spec reuses its owner session. Each flow runs in the light and the dark theme,
 * so axe checks contrast in both.
 */
export default defineConfig({
  testDir: '.',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(CI),
  workers: CI ? 4 : 2,
  reporter: CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: E2E_BASE_URL ?? 'http://localhost:8080',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: 'owner.setup.ts' },
    ...(['light', 'dark'] as const).map((colorScheme) => ({
      name: colorScheme,
      dependencies: ['setup'],
      use: { ...devices['Desktop Chrome'], colorScheme, storageState: OWNER_STATE },
    })),
  ],
});
