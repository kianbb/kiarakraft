import { isStagingDeployment } from '@/lib/deployment-policy';
import { MANUAL_REVIEW } from '@/lib/jobs/policy';
import { scheduleDueJobs, scheduleJobs } from '@/lib/jobs/schedule';
import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { prisma } from '@/lib/prisma';
import {
  createProductSchema,
  ProductInputError,
  readProductInput,
} from '@/lib/product-input';
import { enqueueProductJobs } from '@/lib/jobs/product-enqueue';
import { withRateLimit, sellerProductRateLimit } from '@/lib/rateLimit';
import {
  sanitizeAndValidate,
  SanitizationLevel,
} from '@/lib/input-sanitization';
import * as Sentry from '@sentry/nextjs';
import { withCSRF } from '@/lib/csrf';
import { getBilingualProgress } from '@/lib/progress-messages';

export const runtime = 'nodejs';

// Note: Rate limiter removed from GET - it was calling auth() twice which breaks
// in Next.js 16 due to async cookies() changes. The Stats API (without rate limiter) works fine.
export async function GET(request: NextRequest) {
  try {
    console.log('[seller/products GET] Starting request...');
    const session = await auth();
    if (session?.user?.role === 'SELLER') scheduleDueJobs();
    console.log('[seller/products GET] Session:', {
      hasSession: !!session,
      email: session?.user?.email,
      role: session?.user?.role,
    });

    if (!session?.user?.email || session.user.role !== 'SELLER') {
      console.log(
        '[seller/products GET] Unauthorized - missing session or wrong role'
      );
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    const user = await prisma.user.findUnique({
      where: { email: session.user.email },
      include: { sellerProfile: true },
    });

    if (!user || !user.sellerProfile) {
      return NextResponse.json({ error: 'User not found' }, { status: 404 });
    }

    const { searchParams } = new URL(request.url);
    const limitParam = searchParams.get('limit');
    const limit = limitParam
      ? Math.min(Math.max(1, parseInt(limitParam)), 100)
      : 50;

    const products = await prisma.product.findMany({
      where: { sellerId: user.sellerProfile.id },
      include: {
        images: {
          orderBy: { sortOrder: 'asc' },
        },
      },
      orderBy: { createdAt: 'desc' },
      take: limit,
    });

    // Debug logging for troubleshooting
    console.log(
      '[seller/products] returning',
      products.length,
      'items for seller:',
      user.sellerProfile.id
    );
    console.log('[seller/products] seller email:', session.user.email);
    if (products.length > 0) {
      console.log('[seller/products] first product:', {
        id: products[0].id,
        title: products[0].title,
        active: products[0].active,
        eligibilityStatus: products[0].eligibilityStatus,
      });
    }

    // Disable caching for this dynamic endpoint
    return NextResponse.json(products, {
      headers: {
        'Cache-Control': 'no-store, must-revalidate',
      },
    });
  } catch (error) {
    Sentry.captureException(error);
    console.error('Error fetching seller products:', error);
    return NextResponse.json(
      { error: 'Failed to fetch products' },
      { status: 500 }
    );
  }
}

export const POST = withRateLimit(
  sellerProductRateLimit,
  withCSRF(async function (request: NextRequest) {
    let data: Record<string, unknown> = {};
    try {
      const session = await auth();
      if (session?.user?.role === 'SELLER') scheduleDueJobs();

      if (!session?.user?.email || session.user.role !== 'SELLER') {
        return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
      }

      const user = await prisma.user.findUnique({
        where: { email: session.user.email },
        include: { sellerProfile: true },
      });

      if (!user || !user.sellerProfile) {
        return NextResponse.json({ error: 'User not found' }, { status: 404 });
      }

      data = await readProductInput(request, createProductSchema);
      const useAI = data.useAI as boolean;

      // Comprehensive input validation and sanitization
      const titleValidation = sanitizeAndValidate((data.name as string) || '', {
        maxLength: 200,
        minLength: 1,
        sanitizationLevel: SanitizationLevel.STRICT,
        allowEmpty: false,
        detectThreats: true,
      });

      if (!titleValidation.isValid) {
        console.warn(
          'Product title validation failed:',
          titleValidation.errors
        );
        return NextResponse.json(
          {
            error:
              'Invalid product title: ' + titleValidation.errors.join(', '),
          },
          { status: 400 }
        );
      }

      const descriptionValidation = sanitizeAndValidate(
        (data.description as string) || '',
        {
          maxLength: 5000,
          minLength: 10,
          sanitizationLevel: SanitizationLevel.MODERATE,
          allowEmpty: false,
          detectThreats: true,
        }
      );

      if (!descriptionValidation.isValid) {
        console.warn(
          'Product description validation failed:',
          descriptionValidation.errors
        );
        return NextResponse.json(
          {
            error:
              'Invalid product description: ' +
              descriptionValidation.errors.join(', '),
          },
          { status: 400 }
        );
      }

      // Log security threats for monitoring
      if (titleValidation.threats && titleValidation.threats.length > 0) {
        console.warn(
          'Security threats detected in product title:',
          titleValidation.threats
        );
        Sentry.addBreadcrumb({
          message: 'Security threats in product title',
          data: { threats: titleValidation.threats },
          level: 'warning',
        });
      }

      if (
        descriptionValidation.threats &&
        descriptionValidation.threats.length > 0
      ) {
        console.warn(
          'Security threats detected in product description:',
          descriptionValidation.threats
        );
        Sentry.addBreadcrumb({
          message: 'Security threats in product description',
          data: { threats: descriptionValidation.threats },
          level: 'warning',
        });
      }

      // Resolve categoryId by slug (optional)
      let categoryId: string | undefined;
      if (data.category) {
        const cat = await prisma.category.findUnique({
          where: { slug: data.category as string },
        });
        categoryId = cat?.id;
      }

      const manualReview = isStagingDeployment();
      const sellerProfile = user.sellerProfile;

      const product = await prisma.$transaction(async tx => {
        const created = await tx.product.create({
          data: {
            title: titleValidation.sanitized,
            description: descriptionValidation.sanitized,
            priceToman: data.price as number,
            stock: data.stock as number,
            slug: (data.slug as string) || generateSlug(data.name as string),
            categoryId,
            sellerId: sellerProfile.id,
            active: sellerProfile.verified,
            eligibilityStatus: manualReview ? 'REVIEW' : 'PENDING',
            eligibilityReasons: manualReview
              ? MANUAL_REVIEW
              : getBilingualProgress('step1'),
          },
        });

        if (Array.isArray(data.images) && data.images.length > 0) {
          await tx.listingImage.createMany({
            data: data.images.map(
              (
                img: { url: string; alt?: string; sortOrder?: number },
                index: number
              ) => ({
                productId: created.id,
                url: img.url,
                alt: img.alt || (data.name as string),
                sortOrder: img.sortOrder ?? index,
              })
            ),
          });
        }
        if (!manualReview) await enqueueProductJobs(tx, created, useAI);
        return tx.product.findUniqueOrThrow({
          where: { id: created.id },
          include: { images: { orderBy: { sortOrder: 'asc' } } },
        });
      });

      if (!manualReview) scheduleJobs();
      return NextResponse.json({
        ...product,
        message:
          'Product is under review. You will be notified once the review is complete.',
      });
    } catch (error) {
      if (error instanceof ProductInputError) {
        return NextResponse.json(
          { error: error.message, fields: error.fields },
          { status: error.status }
        );
      }
      Sentry.captureException(error);
      console.error('Error creating product:', error);

      // Provide detailed error message based on error type
      let errorMessage = 'Failed to create product';
      let errorDetails = '';

      if (error instanceof Error) {
        // Check for specific Prisma errors
        if (error.message.includes('Unique constraint')) {
          if (error.message.includes('slug')) {
            errorMessage = 'Failed to generate unique product URL';
            errorDetails = 'Please try again or use a different title';
          } else {
            errorMessage = 'A product with this title already exists';
            errorDetails = 'Please choose a different title';
          }
        } else if (error.message.includes('Foreign key constraint')) {
          errorMessage = 'Invalid category or seller information';
          errorDetails =
            'Please make sure you have completed seller registration';
        } else if (error.message.includes('sellerId')) {
          errorMessage = 'Seller profile not found';
          errorDetails = 'Please complete your seller profile setup first';
        } else if (
          error.message.includes('Invalid `prisma.product.create()` invocation')
        ) {
          errorMessage = 'Invalid product data';
          errorDetails =
            'Please check all required fields are filled correctly';
        } else {
          // Include actual error message for debugging
          errorDetails = error.message;
        }
      }

      return NextResponse.json(
        {
          error: errorMessage,
          details: errorDetails,
          // Include field-specific errors if validation failed
          fields: {
            title:
              data.name && (data.name as string).length < 1
                ? 'Title must be at least 1 character'
                : null,
            description:
              data.description && (data.description as string).length < 10
                ? 'Description must be at least 10 characters'
                : null,
            price:
              !data.price || (data.price as number) <= 0
                ? 'Price must be greater than 0'
                : null,
            stock:
              (data.stock as number) < 0 ? 'Stock cannot be negative' : null,
          },
        },
        { status: 500 }
      );
    }
  })
);

function generateSlug(input: string) {
  // Generate base slug
  let slug = input
    .toString()
    .trim()
    .toLowerCase()
    // Replace Persian spaces and punctuation too
    .replace(/[\s\u200c]+/g, '-')
    .replace(/[^a-z0-9\-]/g, '')
    .replace(/\-+/g, '-')
    .replace(/^\-+|\-+$/g, '');

  // If slug is empty (e.g., all Persian text), use a random string
  if (!slug) {
    slug = 'product';
  }

  // Add a random suffix to ensure uniqueness
  const randomSuffix = Math.random().toString(36).substring(2, 8);
  return `${slug}-${randomSuffix}`;
}
