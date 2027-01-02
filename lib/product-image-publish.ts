import { randomUUID } from 'node:crypto';
import sharp from 'sharp';
import type { PhotoAdjustment } from './photo-adjustment';
import {
  cloudinary,
  deleteImageFromCloudinary,
  type UploadResult,
} from './cloudinary';
import { log } from './log';
import { productPhotoOwnerPrefix } from './product-image-id';
import { readProductImage } from './product-image-input';

type Delivery = 'authenticated' | 'upload';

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
    adjustment,
  }: { uploadId?: string; adjustment?: PhotoAdjustment } = {}
): Promise<T> {
  // Validate the whole batch before any provider calls.
  const originals: Buffer[] = [];
  for (const file of files)
    originals.push(await readProductImage(file, adjustment));

  const attempted: { publicId: string; type: Delivery; existing: boolean }[] =
    [];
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
            const { secure_url, width, height, format, bytes } = result;
            if (!secure_url) return fail();
            resolve({
              public_id: publicId,
              secure_url,
              width,
              height,
              format,
              bytes,
            });
          }
        )
        .once('error', fail)
        .end(bytes);
    });
  }

  try {
    const images: UploadResult[] = [];
    const prefix = productPhotoOwnerPrefix(userId);
    for (const original of originals) {
      const publicCopy = await makePublicCopy(original, adjustment);
      const publicId = prefix + (uploadId ? uploadId + '-' : '') + randomUUID();
      await upload(publicId, 'authenticated', original);
      const image = await upload(publicId, 'upload', publicCopy);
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
