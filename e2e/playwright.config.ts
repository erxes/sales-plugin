import { defineConfig, devices } from '@playwright/test';
import { OWNER_STATE, type PluginOptions } from './fixtures.ts';

// The stack under test: deploy/docker-compose.yml, as CI starts it. It publishes
// the plugin on SALES_PORT; E2E_PLUGIN_URL follows it when that isn't 3399.
const { CI, E2E_BASE_URL, E2E_PLUGIN_URL } = process.env;

/**
 * Daily flows in Chromium against core's web with sales installed, on a fresh
 * database. The setup project creates the organisation through core's API; every
 * spec reuses its owner session. Each flow runs in the light and the dark theme,
 * so axe checks contrast in both.
 */
export default defineConfig<PluginOptions>({
  testDir: '.',
  outputDir: 'test-results',
  fullyParallel: true,
  forbidOnly: Boolean(CI),
  // One per core of CI's 2-core runners, which run the stack too. Four starved the browser: a
  // deal's Products tab took 4 s to mount, and its slips missed their 5 s.
  workers: 2,
  // A flow loads several pages and runs axe on each, which takes seconds on a busy CI runner.
  timeout: 120_000,
  reporter: CI ? [['github'], ['list']] : 'list',
  use: {
    baseURL: E2E_BASE_URL ?? 'http://localhost:8080',
    pluginURL: E2E_PLUGIN_URL ?? 'http://localhost:3399',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
  },
  projects: [
    { name: 'setup', testMatch: 'owner.setup.ts' },
    ...(['light', 'dark'] as const).map((colorScheme) => ({
      name: colorScheme,
      dependencies: ['setup'],
      use: {
        ...devices['Desktop Chrome'],
        colorScheme,
        storageState: OWNER_STATE,
        // The manifest gives browsers the plugin as http://sales:3399, its name on the
        // stack's network; the stack publishes it on this host.
        launchOptions: { args: ['--host-resolver-rules=MAP sales 127.0.0.1'] },
      },
    })),
  ],
});
