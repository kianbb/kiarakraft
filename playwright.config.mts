import { defineConfig } from '@playwright/test';
import { localDir } from './scripts/dev/environment.mjs';
import { browserTarget } from './scripts/dev/browser-target.mjs';
import path from 'node:path';

const { origin } = browserTarget();
const screens = process.env.KK_E2E_SCREENS;

export default defineConfig({
  testDir: './e2e',
  testMatch: screens ? '**/*.screens.mts' : '**/*.spec.mts',
  globalSetup: './e2e/global-setup.mts',
  outputDir: path.join(localDir, 'e2e-results'),
  forbidOnly: !!process.env.CI,
  // The scenarios share one seeded buyer, seller and admin.
  workers: 1,
  timeout: 90_000,
  reporter: 'list',
  use: {
    baseURL: origin,
    browserName: 'chromium',
    serviceWorkers: 'block',
    launchOptions: {
      // Interception sees the first URL of a redirect. Chromium must also
      // refuse off-origin follow-ups, including requests to other local ports.
      args: [
        '--proxy-server=http://127.0.0.1:9',
        `--proxy-bypass-list=<-loopback>;${origin}`,
        '--disable-quic',
        '--force-webrtc-ip-handling-policy=disable_non_proxied_udp',
        '--dns-prefetch-disable',
      ],
    },
  },
  projects: [
    {
      name: 'mobile',
      use: {
        viewport: { width: 390, height: 844 },
        isMobile: true,
        hasTouch: true,
        locale: 'fa-IR',
      },
    },
    {
      name: 'desktop',
      use: { viewport: { width: 1280, height: 800 }, locale: 'en-US' },
    },
  ],
});
