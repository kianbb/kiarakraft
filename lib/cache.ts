import { revalidatePath } from 'next/cache';

// Call after commit. Any product page may show the changed listing as a related card.
export async function revalidateProductPublication() {
  try {
    revalidatePath('/[locale]/(public)/product/[slug]', 'page');
    for (const locale of ['fa', 'en']) {
      revalidatePath(`/${locale}`);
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
