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
