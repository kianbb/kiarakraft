import { after } from 'next/server';
import {
  isProductViewBot,
  productViewSchema,
  recordProductView,
} from '@/lib/events';
import { JsonInputError, readJsonInput } from '@/lib/json-input';
import { prisma } from '@/lib/prisma';
import { publicProductWhere } from '@/lib/public-product';

export async function POST(request: Request) {
  if (request.headers.get('sec-fetch-site') !== 'same-origin') {
    return new Response(null, { status: 403 });
  }
  if (isProductViewBot(request.headers.get('user-agent'))) {
    return new Response(null, { status: 204 });
  }

  try {
    const view = await readJsonInput(request, productViewSchema, 512);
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
  } catch (error) {
    if (error instanceof JsonInputError) {
      return new Response(null, { status: error.status });
    }
    throw error;
  }
}
