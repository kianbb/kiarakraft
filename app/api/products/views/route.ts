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

// The whole route shares a budget. Session IDs and network headers cannot
// create additional ingress buckets.
const queueView = withAtomicRateLimit(
  createAtomicRateLimiter({
    windowMs: 60_000,
    maxRequests: 120,
    keyGenerator: () => 'events:view-ingress',
    failClosed: true,
  }),
  async (_request, view: z.output<typeof productViewSchema>) => {
    after(async () => {
      try {
        await prisma.$transaction(async tx => {
          const product = await tx.product.findFirst({
            where: { id: view.productId, ...publicProductWhere },
            select: { sellerId: true },
          });
          if (product)
            await recordProductView(tx, {
              ...view,
              sellerId: product.sellerId,
            });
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
    return await queueView(request, view);
  } catch (error) {
    if (error instanceof JsonInputError) {
      return new Response(null, { status: error.status });
    }
    throw error;
  }
}
