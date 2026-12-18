import { defineConfig, devices } from '@playwright/test';
export default defineConfig({
  testDir: 'frontend/tests',
  outputDir: 'test-results/demo',
  testMatch: 'demo.spec.ts',
  use: { baseURL: 'http://127.0.0.1:4173' },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1440, height: 1000 } } },
    { name: 'mobile', use: { ...devices['Pixel 7'] } },
  ],
  webServer: { command: 'npm run preview:demo', url: 'http://127.0.0.1:4173', timeout: 20000 },
});
