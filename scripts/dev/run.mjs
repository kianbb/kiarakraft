import { spawn } from 'node:child_process';
import { mkdtemp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  root,
  localDir,
  safeEnvironment,
  readLocalConfig,
} from './environment.mjs';
import { browserTarget, verifyBrowserApplication } from './browser-target.mjs';
import { connectLocal, verifyIdentity } from './database.mjs';

export async function run(command, args, env, options = {}) {
  const child = spawn(command, args, {
    cwd: root,
    env,
    stdio: 'inherit',
    ...options,
  });
  const forward = signal => child.kill(signal);
  const interrupt = () => forward('SIGINT');
  const terminate = () => forward('SIGTERM');
  process.on('SIGINT', interrupt);
  process.on('SIGTERM', terminate);
  try {
    const code = await new Promise((resolve, reject) => {
      child.once('error', reject);
      child.once('exit', (code, signal) => resolve(code ?? (signal ? 1 : 0)));
    });
    if (code !== 0)
      throw new Error(
        `Command failed (${path.basename(command)}, exit ${code}).`
      );
  } finally {
    process.off('SIGINT', interrupt);
    process.off('SIGTERM', terminate);
  }
}

export const nodeTool = (tool, args, env) =>
  run(
    process.execPath,
    [path.join(root, 'node_modules', ...tool.split('/')), ...args],
    env
  );

async function main() {
  const mode = process.argv[2];
  if (
    ['dev', 'start'].includes(mode) &&
    !readLocalConfig().DATABASE_URL &&
    !(process.env.CI && process.env.KK_TEST_DATABASE_URL)
  ) {
    throw new Error('Run npm run setup before starting the local application.');
  }
  const browser = ['e2e', 'e2e-screens'].includes(mode)
    ? browserTarget()
    : undefined;
  const env =
    browser?.env ??
    safeEnvironment({
      kind: ['build-test', 'start-test'].includes(mode) ? 'test' : 'dev',
      nodeEnv: ['build', 'start', 'build-test', 'start-test'].includes(mode)
        ? 'production'
        : mode === 'test'
          ? 'test'
          : 'development',
    });
  switch (mode) {
    case 'test':
      for (const file of [
        'chooseLocale',
        'client-messages',
        'client-telemetry',
        'valid-email',
        'info-pages',
        'class-merge',
        'content-lang',
        'admin.verifySeller',
        'orderStatus',
        'preflight',
        'payments.preflight',
        'offline-payment-redirect',
        'admin-offline-payment',
        'product-moderation',
        'translator',
        'checkout.shipping',
        'cron-auth',
        'auth-session',
        'access',
        'auth-redirect',
        'cart-login',
        'quantity',
        'explore-params',
        'search-text',
        'shop-website',
        'public-products',
        'product-ratings',
        'wishlist',
        'product-image-order',
        'product-image-input',
        'seller.orders',
        'commerce.orderability',
        'dynamic-routes',
        'product-input',
        'translation-budget',
        'password-reset',
        'ai-budget',
        'ai-gateway',
        'deployment-policy',
        'staging-side-effects',
        'staging-extra-boundaries',
        'dependency-adapters',
        'identity-fingerprint',
        'rate-limit-privacy',
        'seller-documents',
        'jobs',
        'events',
      ]) {
        await run(
          process.execPath,
          ['--import', 'tsx', `test/${file}.test.ts`],
          env
        );
      }
      await run(
        process.execPath,
        ['--import', 'tsx', 'test/order-result-links.test.tsx'],
        env
      );
      await run(
        process.execPath,
        ['--test', 'test/service-worker.test.mjs', 'test/page-weight.test.mjs'],
        env
      );
      break;
    case 'build-test':
    case 'build':
      await nodeTool('prisma/build/index.js', ['generate'], env);
      await nodeTool('next/dist/bin/next', ['build'], env);
      break;
    case 'dev':
    case 'start-test':
    case 'start':
      {
        const client = await connectLocal(
          env.DATABASE_URL,
          env.KK_DATABASE_KIND
        );
        try {
          await verifyIdentity(client, env.KK_DATABASE_KIND);
        } finally {
          await client.end();
        }
      }
      if (mode !== 'dev') env.KK_LOCAL_PRODUCTION_BUILD = '1';
      await nodeTool(
        'next/dist/bin/next',
        [
          mode === 'dev' ? 'dev' : 'start',
          '--hostname',
          '127.0.0.1',
          '--port',
          env.PORT,
        ],
        env
      );
      break;
    case 'e2e':
    case 'e2e-screens': {
      await verifyBrowserApplication(env.NEXT_URL, env.DATABASE_URL);
      const browserEnv = {
        ...env,
        PLAYWRIGHT_BROWSERS_PATH: path.join(localDir, 'ms-playwright'),
        KK_E2E_SCREENS: '',
      };
      if (mode === 'e2e-screens') {
        const { mkdir } = await import('node:fs/promises');
        const directory = path.join(localDir, 'screens');
        await mkdir(directory, { recursive: true });
        const timestamp = new Date().toISOString().replace(/[:.]/g, '-');
        browserEnv.KK_E2E_SCREENS = await mkdtemp(
          path.join(directory, timestamp + '-')
        );
      }
      try {
        await nodeTool(
          '@playwright/test/cli.js',
          ['test', ...process.argv.slice(3)],
          browserEnv
        );
      } finally {
        if (browserEnv.KK_E2E_SCREENS) {
          console.log(`Audit screenshots: ${browserEnv.KK_E2E_SCREENS}`);
        }
      }
      break;
    }
    case 'i18n':
      await run(
        process.execPath,
        ['--import', 'tsx', 'test/i18n.smoke.test.ts'],
        env
      );
      break;
    case 'generate':
      await nodeTool('prisma/build/index.js', ['generate'], env);
      break;
    case 'legacy-moderation':
      await run(
        process.execPath,
        ['--import', 'tsx', 'test/moderation.test.ts'],
        env
      );
      break;
    default:
      throw new Error('Unknown isolated command.');
  }
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(error => {
    console.error(error.message);
    process.exitCode = 1;
  });
}
