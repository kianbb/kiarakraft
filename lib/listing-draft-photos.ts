import { productPhotoOwnerPrefix } from './product-image-id';
import { ownsShopPicture } from './shop-picture';

// Gallery rows can also be created from arbitrary HTTPS URLs. Even on an
// existing listing, only accept direct public copies in this uploader's folder.
function draftPhotoUrl(
  value: string,
  userId: string,
  cloud: string | undefined
) {
  if (!ownsShopPicture(value, productPhotoOwnerPrefix(userId), cloud))
    return null;
  return value.replace(
    '/image/upload/',
    '/image/upload/c_limit,h_1024,w_1024/'
  );
}

const maxBytes = 3 * 1024 * 1024;

async function readPhoto(
  url: string,
  signal: AbortSignal,
  transport: typeof fetch
) {
  const response = await transport(url, {
    redirect: 'error',
    cache: 'no-store',
    signal,
  });
  const reader = response.body?.getReader();
  try {
    const mediaType = response.headers.get('content-type')?.split(';')[0];
    if (
      response.status !== 200 ||
      response.redirected ||
      !reader ||
      Number(response.headers.get('content-length')) > maxBytes ||
      (mediaType !== 'image/jpeg' &&
        mediaType !== 'image/webp' &&
        mediaType !== 'image/png')
    )
      throw new Error('Invalid photo response');

    const chunks: Uint8Array[] = [];
    let length = 0;
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      length += value.byteLength;
      if (length > maxBytes) throw new Error('Photo too large');
      chunks.push(value);
    }
    if (!length) throw new Error('Empty photo');
    return { mediaType, data: Buffer.concat(chunks, length) } as const;
  } finally {
    void reader?.cancel().catch(() => {});
  }
}

export async function draftPhotos(
  addresses: string[],
  userId: string,
  cloud: string | undefined,
  signal: AbortSignal,
  transport = fetch,
  timeoutMs = 8000
) {
  const urls: string[] = [];
  for (const address of addresses) {
    const url = draftPhotoUrl(address, userId, cloud);
    if (!url) return null;
    urls.push(url);
  }
  if (!urls.length) return [];
  const controller = new AbortController();
  const combined = AbortSignal.any([
    signal,
    controller.signal,
    AbortSignal.timeout(timeoutMs),
  ]);
  try {
    return await Promise.all(
      urls.map(url => readPhoto(url, combined, transport))
    );
  } catch {
    controller.abort();
    return null;
  }
}
