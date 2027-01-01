export function shopWebsiteUrl(website: string | null) {
  const value = website?.trim();
  if (
    !value ||
    !/^https?:\/\/[^/?#]/i.test(value) ||
    /[\s\\\p{Cc}]/u.test(value)
  ) {
    return null;
  }

  try {
    const url = new URL(value);
    return url.username || url.password ? null : url.href;
  } catch {
    return null;
  }
}
