import {defineConfig} from '@playwright/test'

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  use: {baseURL: 'http://127.0.0.1:5187', viewport: {width: 1440, height: 1000}, reducedMotion: 'reduce'},
  webServer: {
    command: 'npm run dev -- --host 127.0.0.1 --port 5187 --strictPort',
    url: 'http://127.0.0.1:5187',
    reuseExistingServer: !process.env.CI
  }
})
