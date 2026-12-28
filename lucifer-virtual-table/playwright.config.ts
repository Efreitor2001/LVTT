import {defineConfig} from '@playwright/test';
export default defineConfig({
  testDir: './tests/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 45000,
  use: {
    actionTimeout: 15000,
    baseURL: process.env.VTT_TEST_URL ?? 'http://127.0.0.1:5173',
    headless: true,
    channel: process.env.VTT_TEST_BROWSER ?? 'msedge',
    launchOptions: process.env.VTT_TEST_BROWSER === 'chromium' ? {args: ['--enable-unsafe-swiftshader']} : undefined,
    viewport: {width: 1440, height: 960},
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  outputDir: 'outputs/test-results',
});
