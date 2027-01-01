import { defineConfig, devices } from '@playwright/test';

const url = 'http://localhost:4173/pull-request-palace/';

export default defineConfig({
  testDir: 'tests/e2e',
  forbidOnly: !!process.env.CI,
  reporter: process.env.CI ? [['list'], ['html', { open: 'never' }]] : 'list',
  use: { baseURL: url, trace: 'retain-on-failure' },
  projects: [
    { name: 'desktop', use: { ...devices['Desktop Chrome'] } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  // Tests the production build under the GitHub Pages subpath. Run `npm run build` first.
  webServer: {
    command: 'npm run preview -- --base /pull-request-palace/ --port 4173 --strictPort',
    url,
    reuseExistingServer: !process.env.CI,
  },
});
