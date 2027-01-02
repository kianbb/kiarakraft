import { NextRequest, NextResponse } from 'next/server';
import { auth } from '@/lib/auth';
import { validateCSRF } from '@/lib/csrf';
import { withRateLimit, uploadRateLimit } from '@/lib/rateLimit';
import { isStagingDeployment } from '@/lib/deployment-policy';
import { log } from '@/lib/log';
import {
  checkUploadAccount,
  ProductImageInputError,
  readImageMultipart,
  readAdjustment,
  readUploadId,
} from '@/lib/product-image-input';
import { publishProductImages } from '@/lib/product-image-publish';

export const runtime = 'nodejs';

async function uploadHandler(request: NextRequest): Promise<NextResponse> {
  try {
    // Security validations
    if (!validateCSRF(request)) {
      return NextResponse.json(
        { error: 'Invalid request origin' },
        { status: 403 }
      );
    }

    const session = await auth();
    if (
      !session?.user?.id ||
      !['SELLER', 'ADMIN'].includes(session.user.role)
    ) {
      return NextResponse.json({ error: 'Unauthorized' }, { status: 401 });
    }

    // Check Cloudinary config
    if (
      !process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME ||
      !process.env.CLOUDINARY_API_KEY ||
      !process.env.CLOUDINARY_API_SECRET
    ) {
      log.error('product_image_upload_not_configured');
      return NextResponse.json(
        { error: 'Image upload not configured' },
        { status: 500 }
      );
    }

    const formData = await readImageMultipart(request);
    checkUploadAccount(formData, session.user.id);
    const files = formData.getAll('file');
    if (files.length !== 1) {
      return NextResponse.json(
        { error: 'Exactly one image file is required' },
        { status: 400 }
      );
    }
    return await publishProductImages(
      files,
      session.user.id,
      ([image]) =>
        NextResponse.json({
          success: true,
          url: image.secure_url,
          publicId: image.public_id,
          width: image.width,
          height: image.height,
          format: image.format,
          size: image.bytes,
        }),
      {
        adjustment: readAdjustment(formData, files),
        draftId: readUploadId(formData, 'file'),
      }
    );
  } catch (error) {
    if (error instanceof ProductImageInputError) {
      return NextResponse.json(
        { error: error.message },
        { status: error.status }
      );
    }
    log.error('product_image_upload_failed');
    return NextResponse.json(
      {
        error: 'Upload failed. Please try again.',
      },
      { status: 500 }
    );
  }
}

const limitedUpload = withRateLimit(uploadRateLimit, uploadHandler);

export async function POST(request: NextRequest): Promise<Response> {
  if (isStagingDeployment()) {
    return NextResponse.json(
      { error: 'Image uploads are disabled in staging' },
      { status: 403 }
    );
  }
  return limitedUpload(request);
}
