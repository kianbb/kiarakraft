import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { PRODUCT_INPUT_LIMITS } from './product-fields';
import { photoUploadId } from './product-photo';
import sharp from 'sharp';
import {
  brightness,
  minCrop,
  turnedSize,
  type PhotoAdjustment,
} from './photo-adjustment';
import { performSecurityChecks } from './file-validation';

const MAX_FILE_BYTES = 5 * 1024 * 1024;
const MAX_MULTIPART_BYTES = MAX_FILE_BYTES + 64 * 1024;
const MAX_IMAGE_PIXELS = 24_000_000;
const PNG_SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const IMAGE_FORMATS = new Map([
  ['image/jpeg', 'jpeg'],
  ['image/jpg', 'jpeg'],
  ['image/png', 'png'],
  ['image/webp', 'webp'],
]);

export class ProductImageInputError extends Error {
  constructor(
    message: string,
    public readonly status: 400 | 403 | 409 | 413 | 415
  ) {
    super(message);
  }
}

export function checkUploadAccount(data: FormData, userId?: string) {
  const expected = data.getAll('expectedUserId');
  if (expected.length && (expected.length !== 1 || expected[0] !== userId))
    throw new ProductImageInputError('ACCOUNT_CHANGED', 403);
}

const adjustmentSchema = z.strictObject({
  turns: z.int().min(0).max(3),
  crop: z
    .strictObject({
      left: z.int().nonnegative(),
      top: z.int().nonnegative(),
      size: z.int().min(minCrop),
    })
    .nullable(),
  brightness: z
    .int()
    .min(brightness.min)
    .max(brightness.max)
    .multipleOf(brightness.step),
});

export function readAdjustment(
  data: FormData,
  files: FormDataEntryValue[]
): PhotoAdjustment | undefined {
  const entries = data.getAll('adjustment');
  if (!entries.length) return;
  const invalid = new ProductImageInputError('Invalid photo adjustment', 400);
  const [value] = entries;
  if (
    files.length !== 1 ||
    entries.length !== 1 ||
    typeof value !== 'string' ||
    value.length > 512
  )
    throw invalid;
  try {
    return adjustmentSchema.parse(JSON.parse(value));
  } catch {
    throw invalid;
  }
}

export function readUploadId(
  data: FormData,
  field: 'files' | 'file' = 'files'
) {
  const ids = data.getAll('uploadId');
  if (!ids.length) return;
  const id = z.uuid().safeParse(ids[0]);
  const files = Array.from(data.values()).filter(
    value => value instanceof File
  );
  if (
    !id.success ||
    ids.length !== 1 ||
    files.length !== 1 ||
    data.getAll(field).length !== 1 ||
    data.get(field) !== files[0]
  )
    throw new ProductImageInputError('Expected one UUID and one file', 400);
  return id.data.toLowerCase();
}

export async function savedUpload(
  tx: Pick<Prisma.TransactionClient, 'listingImage'>,
  productId: string,
  uploadId: string
) {
  const matches = await tx.listingImage.findMany({
    where: { productId, url: { contains: '/' + uploadId + '-' } },
    select: { id: true, url: true, sortOrder: true, alt: true },
  });
  return matches.find(image => photoUploadId(image.url) === uploadId);
}

// Call inside withImageRevision, after the owned product is locked.
export async function nextPhotoPosition(
  tx: Prisma.TransactionClient,
  productId: string,
  adding: number
) {
  const count = await tx.listingImage.count({ where: { productId } });
  if (count + adding > PRODUCT_INPUT_LIMITS.images)
    throw new ProductImageInputError('PHOTO_LIMIT', 409);
  const last = await tx.listingImage.findFirst({
    where: { productId },
    orderBy: { sortOrder: 'desc' },
    select: { sortOrder: true },
  });
  return (last?.sortOrder ?? -1) + 1;
}

export async function readImageMultipart(
  request: Pick<Request, 'headers' | 'body' | 'signal'>,
  deadline = AbortSignal.timeout(90_000)
): Promise<FormData> {
  const contentType = request.headers.get('content-type') || '';
  if (
    contentType.split(';', 1)[0].trim().toLowerCase() !== 'multipart/form-data'
  ) {
    throw new ProductImageInputError('Expected a multipart image upload', 415);
  }
  const contentLength = request.headers.get('content-length');
  if (contentLength !== null && !/^\d+$/.test(contentLength)) {
    throw new ProductImageInputError('Invalid upload length', 400);
  }
  const tooLarge = () =>
    new ProductImageInputError('Image upload is too large', 413);
  if (contentLength !== null && Number(contentLength) > MAX_MULTIPART_BYTES) {
    throw tooLarge();
  }

  const invalidBody = () =>
    new ProductImageInputError('Invalid image upload', 400);
  const signal = AbortSignal.any([request.signal, deadline]);
  if (!request.body || signal.aborted) throw invalidBody();

  const reader = request.body.getReader();
  const cancel = () => void reader.cancel().catch(() => {});
  signal.addEventListener('abort', cancel, { once: true });
  let size = 0;
  // A single bounded buffer avoids retaining an arbitrary number of chunks.
  const bytes = new Uint8Array(MAX_MULTIPART_BYTES);
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (signal.aborted) throw invalidBody();
      if (done) break;
      if (value.byteLength > MAX_MULTIPART_BYTES - size) {
        cancel();
        throw tooLarge();
      }
      bytes.set(value, size);
      size += value.byteLength;
    }
    return await new Response(bytes.subarray(0, size), {
      headers: { 'content-type': contentType },
    }).formData();
  } catch (error) {
    if (error instanceof ProductImageInputError) throw error;
    throw invalidBody();
  } finally {
    signal.removeEventListener('abort', cancel);
    reader.releaseLock();
  }
}

function hasMatchingSignature(buffer: Buffer, format: string): boolean {
  if (format === 'jpeg') {
    return buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff;
  }
  if (format === 'png') return buffer.subarray(0, 8).equals(PNG_SIGNATURE);
  return (
    buffer.toString('ascii', 0, 4) === 'RIFF' &&
    buffer.toString('ascii', 8, 12) === 'WEBP'
  );
}

// The PNG decoder may expose only the default image for APNG. Inspect the
// bounded chunk list so accepting a single decoded frame cannot admit APNG.
function isStaticPng(buffer: Buffer): boolean {
  for (let offset = 8; offset + 12 <= buffer.length;) {
    const length = buffer.readUInt32BE(offset);
    const end = offset + length + 12;
    if (end > buffer.length) return false;
    const type = buffer.toString('latin1', offset + 4, offset + 8);
    if (type === 'acTL' || type === 'fcTL' || type === 'fdAT') return false;
    if (type === 'IEND') return length === 0 && end === buffer.length;
    offset = end;
  }
  return false;
}

export async function readProductImage(
  value: FormDataEntryValue | null,
  adjustment?: PhotoAdjustment
): Promise<Buffer> {
  if (!(value instanceof File) || value.size === 0) {
    throw new ProductImageInputError('A non-empty image file is required', 400);
  }
  if (value.size > MAX_FILE_BYTES) {
    throw new ProductImageInputError(
      'File too large. Maximum size is 5MB.',
      413
    );
  }
  const format = IMAGE_FORMATS.get(value.type);
  if (!format) {
    throw new ProductImageInputError(
      'Only JPEG, PNG, and WebP images are allowed',
      415
    );
  }
  const buffer = Buffer.from(await value.arrayBuffer());
  if (!hasMatchingSignature(buffer, format)) {
    throw new ProductImageInputError(
      'Image content does not match its file type',
      415
    );
  }

  const invalidImage = () =>
    new ProductImageInputError(
      'Upload a valid, non-animated image up to 24 megapixels',
      400
    );
  if (
    !performSecurityChecks(buffer).isSafe ||
    (format === 'png' && !isStaticPng(buffer))
  ) {
    throw invalidImage();
  }
  try {
    const image = sharp(buffer, {
      failOn: 'warning',
      limitInputPixels: MAX_IMAGE_PIXELS,
    });
    const {
      format: detectedFormat,
      autoOrient,
      width,
      height,
      pages = 1,
    } = await image.metadata();
    if (
      detectedFormat !== format ||
      !width ||
      !height ||
      width * height > MAX_IMAGE_PIXELS ||
      pages !== 1
    ) {
      throw invalidImage();
    }
    if (adjustment?.crop) {
      const frame = turnedSize(autoOrient, adjustment.turns);
      const { left, top, size } = adjustment.crop;
      if (left + size > frame.width || top + size > frame.height)
        throw invalidImage();
    }
    // Decode all pixels without retaining full-color output. Return the
    // original bytes so validation never replaces or transforms the photo.
    await image
      .removeAlpha()
      .greyscale()
      .raw({ depth: 'uchar' })
      .timeout({ seconds: 8 })
      .toBuffer();
  } catch {
    throw invalidImage();
  }
  return buffer;
}
