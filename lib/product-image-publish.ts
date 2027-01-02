import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { PhotoAdjustment } from './photo-adjustment';
import {
  cloudinary,
  deleteImageFromCloudinary,
  type UploadResult,
} from './cloudinary';
import { log } from './log';
import { draftPhotoId, productPhotoOwnerPrefix } from './product-image-id';
import { readProductImage } from './product-image-input';

type Delivery = 'authenticated' | 'upload';
type Attempt = { publicId: string; type: Delivery; existing: boolean };

function publicResult({
  public_id,
  secure_url,
  width,
  height,
  format,
  bytes,
}: UploadResult): UploadResult {
  return { public_id, secure_url, width, height, format, bytes };
}

// Overwrite is disabled. Only the first writer publishes a draft's public
// copy. A repeat may arrive after either the browser or server lost a reply.
async function recoverDraft(attempt: Attempt): Promise<UploadResult> {
  let saved;
  try {
    saved = await cloudinary.api.resource(attempt.publicId, {
      resource_type: 'image',
      type: 'upload',
    });
  } catch (lookup) {
    const failure = lookup as {
      http_code?: number;
      error?: { http_code?: number };
    };
    // A failed lookup is not proof that this attempt owns the original.
    // Preserve any prior pair until the provider can confirm its state.
    if ((failure?.error?.http_code ?? failure?.http_code) !== 404) {
      attempt.existing = true;
      log.error('product_image_upload_recovery_failed');
    }
    throw new Error('Image upload failed');
  }
  attempt.existing = true;
  if (
    saved?.public_id !== attempt.publicId ||
    saved.type !== 'upload' ||
    !saved.secure_url
  )
    throw new Error('Image upload failed');
  return publicResult(saved);
}

// Keep the decoded image in its source format, including any alpha channel.
// Sharp converts to sRGB and strips metadata by default.
function makePublicCopy(original: Buffer, adjustment?: PhotoAdjustment) {
  const image = sharp(original, { failOn: 'warning' }).autoOrient();
  if (adjustment) {
    const { turns, crop, brightness } = adjustment;
    if (turns) image.rotate(turns * 90);
    if (crop)
      image.extract({
        left: crop.left,
        top: crop.top,
        width: crop.size,
        height: crop.size,
      });
    // A single multiplier affects the colour channels equally and skips alpha.
    if (brightness !== 100) image.linear(brightness / 100, 0);
  }
  return image
    .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
    .toColourspace('srgb')
    .jpeg({ quality: 95, chromaSubsampling: '4:4:4', force: false })
    .webp({ quality: 95, force: false })
    .timeout({ seconds: 8 })
    .toBuffer();
}

export async function publishProductImages<T>(
  files: FormDataEntryValue[],
  userId: string,
  publish: (images: UploadResult[]) => T | Promise<T>,
  {
    uploadId,
    draftId,
    adjustment,
  }: { uploadId?: string; draftId?: string; adjustment?: PhotoAdjustment } = {}
): Promise<T> {
  // Validate the whole batch before any provider calls.
  const originals: Buffer[] = [];
  for (const file of files)
    originals.push(await readProductImage(file, adjustment));

  const attempted: Attempt[] = [];
  async function upload(publicId: string, type: Delivery, bytes: Buffer) {
    // A transport error can arrive after the provider has stored the asset.
    const attempt = { publicId, type, existing: false };
    attempted.push(attempt);
    return new Promise<UploadResult | undefined>((resolve, reject) => {
      const fail = () => reject(new Error('Image upload failed'));
      cloudinary.uploader
        .upload_stream(
          {
            public_id: publicId,
            resource_type: 'image',
            type,
            overwrite: false,
            disable_promises: true,
          },
          (error, result) => {
            if (error || !result) return fail();
            if (result.existing === true) {
              attempt.existing = true;
              return fail();
            }
            if (result.public_id !== publicId || result.type !== type)
              return fail();
            if (type === 'authenticated') return resolve(undefined);
            if (!result.secure_url) return fail();
            resolve(publicResult(result));
          }
        )
        .once('error', fail)
        .end(bytes);
    }).catch(error => {
      if (draftId && type === 'authenticated') return recoverDraft(attempt);
      throw error;
    });
  }

  try {
    const images: UploadResult[] = [];
    const prefix = productPhotoOwnerPrefix(userId);
    for (const original of originals) {
      const publicCopy = await makePublicCopy(original, adjustment);
      const publicId =
        prefix +
        (draftId
          ? draftPhotoId(draftId, original, adjustment)
          : (uploadId ? uploadId + '-' : '') + randomUUID());
      const recovered = await upload(publicId, 'authenticated', original);
      const image = recovered ?? (await upload(publicId, 'upload', publicCopy));
      if (!image) throw new Error('Image upload failed');
      images.push(image);
    }
    return await publish(images);
  } catch (error) {
    const cleanup = await Promise.all(
      attempted
        .filter(({ existing }) => !existing)
        .map(({ publicId, type }) => deleteImageFromCloudinary(publicId, type))
    );
    if (cleanup.includes(false))
      log.error('product_image_upload_cleanup_failed');
    throw error;
  }
}
