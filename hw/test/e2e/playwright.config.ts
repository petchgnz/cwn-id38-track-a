import fs from 'node:fs';
import { defineConfig, devices } from '@playwright/test';

const baseURL = process.env.BASE_URL || 'http://127.0.0.1:3430';
const fallbackChromium = '/root/.cache/ms-playwright/chromium-1254/chrome-linux64/chrome';

function resolveLaunchOptions(): { executablePath?: string } {
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    return { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH };
  }
  // Use Playwright-managed Chromium when installed; fall back to system cache if missing.
  try {
    // eslint-disable-next-line @typescript-eslint/no-require-imports
    const { chromium } = require('@playwright/test');
    const managed = chromium.executablePath();
    if (managed && fs.existsSync(managed)) {
      return {};
    }
  } catch {
    // ignore
  }
  if (fs.existsSync(fallbackChromium)) {
    return { executablePath: fallbackChromium };
  }
  return {};
}

export default defineConfig({
  testDir: '.',
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  workers: 1,
  retries: 0,
  timeout: 120_000,
  expect: {
    timeout: 15_000,
  },
  outputDir: 'test-results',
  globalSetup: './global-setup.ts',
  reporter: [
    ['list'],
    ['json', { outputFile: 'test-results/results.json' }],
  ],
  use: {
    baseURL,
    viewport: { width: 960, height: 600 },
    video: 'on',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    launchOptions: resolveLaunchOptions(),
  },
  projects: [
    {
      name: 'chromium',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 960, height: 600 },
        video: 'on',
        launchOptions: resolveLaunchOptions(),
      },
    },
  ],
});
