// Compare the original path too. URL parsing normalizes even encoded dot segments.
function uploadPath(value: string, cloud: string | undefined) {
  if (!cloud) return null;
  try {
    const url = new URL(value);
    if (
      url.origin !== 'https://res.cloudinary.com' ||
      value !== url.origin + url.pathname
    )
      return null;
    const [, account, resource, type, ...path] = url.pathname.split('/');
    if (account !== cloud || resource !== 'image' || type !== 'upload')
      return null;
    return path;
  } catch {
    return null;
  }
}

export function ownsShopPicture(
  value: string,
  ownerPrefix: string,
  cloud: string | undefined
) {
  const path = uploadPath(value, cloud);
  if (!path) return false;
  if (/^v\d+$/.test(path[0])) path.shift();
  const file = path.pop();
  return (
    !!file &&
    /^[\w-]+\.(?:jpe?g|png|webp)$/i.test(file) &&
    path.join('/') + '/' === ownerPrefix
  );
}

// Older uploads may predate seller folders. Only render direct image files.
export function shopPicture(value: string | null) {
  const src = value?.trim();
  if (!src) return null;
  if (/^\/[\w/-]+\.(?:jpe?g|png|webp)$/i.test(src) && !src.startsWith('//'))
    return src;
  if (process.env.NEXT_PUBLIC_KK_STAGING === 'true') return null;
  const path = uploadPath(src, process.env.NEXT_PUBLIC_CLOUDINARY_CLOUD_NAME);
  if (!path) return null;
  const file = path.pop();
  // Reject delivery instructions before the version or asset path.
  if (
    path.length &&
    /^(?:[a-z]_|ar_|bo_|co_|fl_|if_|pg_|dpr_|s--)/.test(path[0])
  )
    return null;
  return file &&
    /^[\w.-]+\.(?:jpe?g|png|webp|gif|avif)$/i.test(file) &&
    path.every(folder => /^[\w.-]+$/.test(folder))
    ? src
    : null;
}
