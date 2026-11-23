import { defineConfig } from '@playwright/test'

// PS del registro contra Supabase local desechable. Ejecutar mediante test:e2e.
export default defineConfig({
  testDir: './test',
  testMatch: 'sistema.spec.ts',
  workers: 1,
  timeout: 45000,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [['list'], ['json', { outputFile: 'test-results/ejecuciones.json' }]],
  use: { baseURL: 'http://localhost:3100', headless: true, trace: 'off' },
  projects: [
    { name: 'desktop', use: { browserName: 'chromium', viewport: { width: 1440, height: 1000 } } },
    {
      name: 'mobile',
      use: {
        browserName: 'chromium',
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
      },
    },
  ],
  webServer: {
    command: 'pnpm dev --port 3100',
    url: 'http://localhost:3100',
    reuseExistingServer: false,
    env: {
      VITE_SUPABASE_URL: process.env.SABOR_E2E_URL ?? '',
      VITE_SUPABASE_PUBLISHABLE_KEY: process.env.SABOR_E2E_KEY ?? '',
    },
  },
})
