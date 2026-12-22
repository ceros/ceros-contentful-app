// First, so .env populates process.env before anything reads it.
import 'dotenv/config'
import { defineConfig, devices } from '@playwright/test'
import { CONFIG_TIMEOUTS, TIMEOUTS } from '@constants/timeouts'

const LIVE = /live\.spec\.ts/

export default defineConfig({
  testDir: './tests',
  globalSetup: require.resolve('./global-setup'),
  fullyParallel: true,
  workers: 4,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  reporter: [['html', { open: 'never' }], ['list']],
  timeout: CONFIG_TIMEOUTS.TEST,
  globalTimeout: CONFIG_TIMEOUTS.GLOBAL,
  expect: { timeout: TIMEOUTS.SHORT },
  use: {
    ...devices['Desktop Chrome'],
    channel: 'chrome',
    // The app, its preview and the host are on different sites. In separate processes, Chrome can
    // send a click to the wrong frame just after the layout changes.
    launchOptions: { args: ['--disable-site-isolation-trials'] },
    viewport: { width: 1440, height: 1000 },
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    actionTimeout: CONFIG_TIMEOUTS.ACTION,
    navigationTimeout: CONFIG_TIMEOUTS.NAVIGATION,
  },
  projects: [
    // No network, account or secret: Ceros is stubbed and every other request is refused.
    { name: 'stubbed', testIgnore: LIVE },
    // The same app against the real Ceros dev environment.
    {
      name: 'live',
      testMatch: LIVE,
      timeout: CONFIG_TIMEOUTS.LIVE_TEST,
      expect: { timeout: TIMEOUTS.MEDIUM },
    },
  ],
})
