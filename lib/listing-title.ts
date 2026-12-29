import { canPurchase } from './product-moderation';

export const listingTitleTranslations = {
  where: { locale: { in: ['fa', 'en'] } },
  select: { locale: true, title: true },
};

export function listingLocale(url: string) {
  return new URL(url).searchParams.get('locale') === 'en' ? 'en' : 'fa';
}

type TitleProduct = {
  title: string;
  translations: { locale: string; title: string }[];
};

type TitleSnapshot = {
  snapshotTitle?: string | null;
  snapshotTitleEn?: string | null;
};

export function translatedTitle(product: TitleProduct, locale: string) {
  return product.translations.find(row => row.locale === locale)?.title || null;
}

export function snapshotListingTitle(product: TitleProduct) {
  return {
    snapshotTitle: translatedTitle(product, 'fa') ?? product.title,
    snapshotTitleEn: translatedTitle(product, 'en'),
  };
}

export function recordedTitle(snapshot: TitleSnapshot, locale: string) {
  return (
    (locale === 'en' ? snapshot.snapshotTitleEn : null) ??
    snapshot.snapshotTitle ??
    null
  );
}

export function orderItemTitle(
  item: TitleSnapshot & {
    product: TitleProduct & Parameters<typeof canPurchase>[0];
  },
  locale: string
) {
  if (locale === 'en' && item.snapshotTitleEn) return item.snapshotTitleEn;
  if ((locale !== 'en' && item.snapshotTitle) || !canPurchase(item.product)) {
    return recordedTitle(item, locale);
  }
  return (
    translatedTitle(item.product, locale) ??
    item.snapshotTitle ??
    item.product.title
  );
}
