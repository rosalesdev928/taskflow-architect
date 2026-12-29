import { defineConfig, devices } from '@playwright/test';

// Runs against the complete system: docker compose up --build --wait
export default defineConfig({
  testMatch: '*.spec.ts',
  fullyParallel: true,
  forbidOnly: !!process.env.CI,
  reporter: 'list',
  use: {
    baseURL: process.env.BASE_URL || 'http://localhost:8088',
    locale: 'es-PE',
    trace: 'retain-on-failure',
  },
  projects: [
    { name: 'desktop', use: devices['Desktop Chrome'] },
    { name: 'mobile', use: devices['Pixel 7'] },
  ],
});
