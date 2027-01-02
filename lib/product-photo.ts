const maxBytes = 1_800_000;

// Only the final asset name identifies a choice. Ignore directories and queries.
export function photoUploadId(url: string) {
  const path = url.split(/[?#]/, 1)[0];
  return /\/([a-f0-9-]{36})-[a-f0-9-]{36}(?:\.\w+)?$/i.exec(path)?.[1];
}

export function photoDimensions(width: number, height: number, limit = 2000) {
  const scale = Math.min(1, limit / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

function encode(canvas: HTMLCanvasElement, quality: number) {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      blob => (blob ? resolve(blob) : reject(new Error())),
      'image/jpeg',
      quality
    );
  });
}

export async function preparePhoto(file: File) {
  // Decode even small files to check their dimensions. No object URL is needed.
  const bitmap = await createImageBitmap(file, {
    imageOrientation: 'from-image',
  });
  try {
    const longest = Math.max(bitmap.width, bitmap.height);
    if (
      longest <= 2000 &&
      file.size <= maxBytes &&
      ['image/jpeg', 'image/jpg', 'image/png', 'image/webp'].includes(file.type)
    )
      return file;

    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { alpha: false });
    if (!ctx) throw new Error();
    for (
      let limit = Math.min(2000, longest);
      limit > 0;
      limit = Math.floor(limit * 0.75)
    ) {
      const size = photoDimensions(bitmap.width, bitmap.height, limit);
      canvas.width = size.width;
      canvas.height = size.height;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, size.width, size.height);
      ctx.drawImage(bitmap, 0, 0, size.width, size.height);
      for (const quality of [0.9, 0.78, 0.65]) {
        const jpeg = await encode(canvas, quality);
        if (jpeg.type !== 'image/jpeg') throw new Error();
        if (jpeg.size <= maxBytes)
          return new File([jpeg], file.name.replace(/\.[^.]*$/, '') + '.jpg', {
            type: jpeg.type,
          });
      }
    }
    throw new Error();
  } finally {
    bitmap.close();
  }
}

// Inspect only product photos. Measure the actual upload, including its
// camera orientation, and sample a small white-backed copy for exposure.
export async function inspectPhoto(file: File) {
  const reduced = await preparePhoto(file);
  const bitmap = await createImageBitmap(reduced, {
    imageOrientation: 'from-image',
  });
  try {
    const { width, height } = bitmap;
    const canvas = document.createElement('canvas');
    canvas.width = canvas.height = 32;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error();
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, 32, 32);
    ctx.drawImage(bitmap, 0, 0, 32, 32);
    const { data } = ctx.getImageData(0, 0, 32, 32);
    let sum = 0;
    for (let i = 0; i < data.length; i += 4) {
      sum += 0.2126 * data[i] + 0.7152 * data[i + 1] + 0.0722 * data[i + 2];
    }
    // Keep only a small canvas for the waiting row. Never decode the
    // entire queue again when the thumbnails mount.
    const thumbnail = document.createElement('canvas');
    const size = photoDimensions(width, height, 160);
    thumbnail.width = size.width;
    thumbnail.height = size.height;
    const preview = thumbnail.getContext('2d');
    if (!preview) throw new Error();
    preview.drawImage(bitmap, 0, 0, size.width, size.height);
    return {
      reduced,
      thumbnail,
      width,
      height,
      small: Math.max(width, height) < 800,
      dark: sum / (32 * 32) < 50,
    };
  } finally {
    bitmap.close();
  }
}

export type InspectedPhoto = Awaited<ReturnType<typeof inspectPhoto>>;
