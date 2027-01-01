// Compare the original path too. URL parsing normalizes even encoded dot segments.
export function ownsShopPicture(
  value: string,
  ownerPrefix: string,
  cloud: string | undefined
) {
  if (!cloud) return false;
  try {
    const url = new URL(value);
    if (
      url.origin !== 'https://res.cloudinary.com' ||
      value !== url.origin + url.pathname
    )
      return false;
    const [, account, resource, type, ...path] = url.pathname.split('/');
    if (account !== cloud || resource !== 'image' || type !== 'upload')
      return false;
    if (/^v\d+$/.test(path[0])) path.shift();
    const file = path.pop();
    return (
      !!file &&
      /^[\w-]+\.(?:jpe?g|png|webp)$/i.test(file) &&
      path.join('/') + '/' === ownerPrefix
    );
  } catch {
    return false;
  }
}

// Older shops could save arbitrary URLs. Never hand those to the image optimizer.
export function shopPicture(value: string | null) {
  const src = value?.trim();
  if (!src) return null;
  if (/^\/[\w/-]+\.(?:jpe?g|png|webp)$/i.test(src) && !src.startsWith('//'))
    return src;
  if (process.env.NEXT_PUBLIC_KK_STAGING === 'true') return null;
  try {
    const url = new URL(src);
    if (
      url.origin === 'https://res.cloudinary.com' &&
      !url.username &&
      !url.password
    )
      return url.href;
  } catch {
    return null;
  }
  return null;
}
