// Digits and punctuation give no language evidence, and an English text may
// include a Persian craft term.
export function mainlyPersian(value: string) {
  const letters = value.match(/\p{L}/gu) ?? [];
  const persian = letters.filter(letter => /\p{Script=Arabic}/u.test(letter));
  return persian.length > letters.length / 2;
}

// Marks content that is not in the page's language, for the font and for
// screen readers. Text without letters has no language of its own.
export function contentLang(value: string, locale: string) {
  if (!/\p{L}/u.test(value)) return undefined;
  const lang = mainlyPersian(value) ? 'fa' : 'en';
  return lang === locale ? undefined : lang;
}

// A short Persian fact can hold more Latin than Persian letters, such as
// "عرض 20 cm / 8 in". Any Persian word keeps it Persian.
export function factLang(value: string, locale: string) {
  return contentLang(
    value.match(/\p{Script=Arabic}+/gu)?.join('') ?? value,
    locale
  );
}

function titleFromSlug(slug: string) {
  return slug
    .split('-')
    .map(word => word.charAt(0).toUpperCase() + word.slice(1))
    .join(' ');
}

// English pages show the Latin shop handle when the maker's name is Persian.
export function makerName(
  seller: { displayName: string; handle: string | null },
  locale: string,
  publicName: string
) {
  return locale === 'en' &&
    seller.handle &&
    /[\u0600-\u06FF]/.test(seller.displayName)
    ? titleFromSlug(seller.handle)
    : publicName;
}

// The product page and search must suppress untranslated English fields
// independently. Saved English may include Persian craft names.
export function untranslatedEnglish(value: string, useSaved: boolean) {
  return useSaved ? mainlyPersian(value) : /[\u0600-\u06FF]/.test(value);
}

export function englishProductTitle(
  slug: string,
  title: string,
  useSaved: boolean
) {
  return untranslatedEnglish(title, useSaved) ? titleFromSlug(slug) : title;
}
