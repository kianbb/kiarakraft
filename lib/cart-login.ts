export function cartLoginHref(locale: string, productSlug: string) {
  const query = new URLSearchParams({
    callbackUrl: `/${locale}/product/${encodeURIComponent(productSlug)}`,
  });
  return `/${locale}/auth/login?${query}`;
}
