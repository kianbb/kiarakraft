export function loginHref(locale: string, callbackUrl: string) {
  return `/${locale}/auth/login?${new URLSearchParams({ callbackUrl })}`;
}

export function productLoginHref(locale: string, productSlug: string) {
  return loginHref(
    locale,
    `/${locale}/product/${encodeURIComponent(productSlug)}`
  );
}

export function cartLoginHref(locale: string, productSlug: string) {
  return productLoginHref(locale, productSlug) + '&reason=cart';
}
