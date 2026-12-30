import { after } from 'next/server';
import type { z } from 'zod';
import {
  isProductViewBot,
  productViewSchema,
  recordProductView,
} from '@/lib/events';
import { JsonInputError, readJsonInput } from '@/lib/json-input';
import { prisma } from '@/lib/prisma';
import { publicProductWhere } from '@/lib/public-product';
import {
  createAtomicRateLimiter,
  withAtomicRateLimit,
} from '@/lib/rateLimit-atomic';

// A small per-instance burst allowance protects the pool before the shared
// database limiter runs. No per-client state, timers or background cleanup.
const burst = 12;
const requestsPerMinute = 120;
let tokens = burst;
let lastRefill = performance.now();

function takeToken() {
  const now = performance.now();
  tokens = Math.min(
    burst,
    tokens + ((now - lastRefill) * requestsPerMinute) / 60_000
  );
  lastRefill = now;
  if (tokens < 1) return false;
  tokens--;
  return true;
}

// The whole route shares a budget. Session IDs and network headers cannot
// create additional ingress buckets.
const queueView = withAtomicRateLimit(
  createAtomicRateLimiter({
    windowMs: 60_000,
    maxRequests: requestsPerMinute,
    keyGenerator: () => 'events:view-ingress',
    failClosed: true,
  }),
  async (_request, view: z.output<typeof productViewSchema>) => {
    after(async () => {
      try {
        await prisma.$transaction(async tx => {
          const product = await tx.product.findFirst({
            where: { id: view.productId, ...publicProductWhere },
            select: { id: true },
          });
          if (product) await recordProductView(tx, view);
        });
      } catch {
        console.error('Failed to record product view');
      }
    });
    return new Response(null, { status: 204 });
  }
);

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') !== 'same-origin') {
    return new Response(null, { status: 403 });
  }
  if (isProductViewBot(request.headers.get('user-agent'))) {
    return new Response(null, { status: 204 });
  }

  try {
    const view = await readJsonInput(request, productViewSchema, 512);
    if (!takeToken()) {
      return new Response(null, {
        status: 429,
        headers: { 'Retry-After': '1', 'X-RateLimit-Remaining': '0' },
      });
    }
    return await queueView(request, view);
  } catch (error) {
    if (error instanceof JsonInputError) {
      return new Response(null, { status: error.status });
    }
    throw error;
  }
}
