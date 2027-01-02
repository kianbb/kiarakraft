import { revalidatePath } from 'next/cache';

// Call only after commit. An order may contain several listings.
export async function revalidateProductPublication(
  ...products: { slug: string }[]
) {
  if (!products.length) return;
  const slugs = new Set(products.map(product => product.slug));
  try {
    for (const locale of ['fa', 'en']) {
      revalidatePath(`/${locale}`);
      for (const slug of slugs) revalidatePath(`/${locale}/product/${slug}`);
      revalidatePath(`/${locale}/admin/moderation`);
    }
  } catch {
    // A refresh failure must not make a committed payment or upload look retryable.
    console.warn('Product page refresh failed');
  }
}

// A change in shop verification affects every listing, including cached
// product pages and previously missing shop pages in both languages.
export async function revalidateSellerPublication(sellerId: string) {
  for (const locale of ['fa', 'en']) {
    revalidatePath(`/${locale}`);
    revalidatePath(`/${locale}/explore`);
    revalidatePath(`/${locale}/admin/sellers/${sellerId}`);
  }
  revalidatePath('/[locale]/(public)/product/[slug]', 'page');
  revalidatePath('/[locale]/shop/[handle]', 'page');
  revalidatePath('/sitemap/products.xml');
  revalidatePath('/sitemap/shops.xml');
}
